# Production-Readiness Upgrade Plan

## Task 3 — Elevating the Microservices Stack to Near-Production Level

**Repository:** mostafamedhat1983/Task2  |  **Proxy:** Traefik  |  **Approach:** Incremental, branch-based

---

## 1. Guiding Principles (Simplest Path + Best Practices)

The goal is to reach a near-production system with minimal risk and maximum reuse of the existing repo. Follow these principles throughout:

- **Reuse, do not rewrite:** keep the existing backend/db/frontend/proxy folder structure.
- **One branch, one milestone:** create a branch (e.g. `v2-production`) and merge only after each stage works.
- **Incremental rollout:** implement and test one numbered task at a time, in the dependency order below — do not jump ahead.
- **Everything as code:** all changes live in `compose.yml`, Dockerfiles, and config files committed to Git — no manual server changes.
- **Fail small:** test each stage locally with `docker compose up` before moving to the next.

---

## 2. Key Architecture Decision: Traefik as the Core Proxy

Traefik is selected over Nginx/Caddy because it natively covers almost every requirement in a single tool: automatic service discovery via Docker labels, built-in Let's Encrypt ACME support, load balancing, rate limiting and IP filtering middlewares, a Prometheus metrics endpoint, and a live dashboard.

| Requirement | Traefik Feature | Task Mapped |
|---|---|---|
| SSL + Auto-Renew | ACME certificatesResolvers (Let's Encrypt) | Task 4 |
| Load Balancing | Automatic across replica containers with same label | Task 3 |
| Rate Limiting | Built-in RateLimit middleware | Task 5 |
| IP Blocking | ipWhiteList / ipDenyList middleware | Task 5 |
| Service Discovery | Docker provider, label-based routing | Task 1, 3 |
| Metrics | Native Prometheus metrics endpoint | Task 8 |
| Canary / Blue-Green | Weighted round robin across services | Bonus / Task 9-10 |

---

## 3. Execution Order (Dependency-First)

Implement in this order — each stage builds on the previous one, minimizing rework:

1. Networks split (internal / external) — foundation for isolation.
2. Traefik proxy replacing Nginx, with basic HTTP routing (no SSL yet).
3. SSL via ACME + domain binding + auto-renew.
4. Redis caching layer in front of the backend.
5. Backend + Proxy replicas for load balancing.
6. Security layer: API Key, Rate Limiting, IP blocking.
7. Centralized logging (Loki + Promtail + Grafana).
8. Automated MySQL backup container.
9. Alerting rules in Prometheus + Alertmanager.
10. Image versioning strategy (tags per service).
11. MySQL failover (replica + Traefik/backend fallback).
12. Load testing across the full stack.

---

## 4. Stage-by-Stage Implementation

### Stage 1 — Split Internal / External Networks

**Goal:** isolate sensitive services (Backend, DB, Redis) so they are unreachable except through the Proxy.

Best practice: define two custom bridge networks in `compose.yml`; only Traefik and Frontend touch both.

```yaml
networks:
  external_net:
    driver: bridge
  internal_net:
    driver: bridge
    internal: true   # no direct route to outside world

services:
  traefik:
    networks: [external_net, internal_net]
  frontend:
    networks: [external_net]
  backend:
    networks: [internal_net]
  db:
    networks: [internal_net]
  redis:
    networks: [internal_net]
```

- Setting `internal: true` on `internal_net` blocks any external routing from that network.
- Verify isolation: `docker exec` into frontend and confirm it cannot reach db directly, only via backend/proxy.

---

### Stage 2 — Replace Nginx with Traefik

**Goal:** single proxy handling routing, discovery, and (later) SSL/LB/security.

```yaml
traefik:
  image: traefik:v3.0
  command:
    - --providers.docker=true
    - --providers.docker.exposedByDefault=false
    - --entrypoints.web.address=:80
    - --api.dashboard=true
  ports:
    - "80:80"
    - "8080:8080"   # dashboard
  volumes:
    - /var/run/docker.sock:/var/run/docker.sock:ro
  networks: [external_net, internal_net]

backend:
  labels:
    - traefik.enable=true
    - traefik.http.routers.api.rule=Host(`api.yourdomain.com`)
    - traefik.http.services.api.loadbalancer.server.port=3000
```

- Never mount the Docker socket as read-write — always use `:ro` for security.
- Set `exposedByDefault=false` so only explicitly labeled containers are routed.

---

### Stage 3 — SSL via ACME + Domain + Auto-Renew

**Goal:** HTTPS with zero manual certificate handling.

```yaml
command:
  - --certificatesresolvers.myresolver.acme.email=you@domain.com
  - --certificatesresolvers.myresolver.acme.storage=/letsencrypt/acme.json
  - --certificatesresolvers.myresolver.acme.httpchallenge=true
  - --certificatesresolvers.myresolver.acme.httpchallenge.entrypoint=web
  - --entrypoints.websecure.address=:443
volumes:
  - ./letsencrypt:/letsencrypt
ports:
  - "443:443"

labels:
  - traefik.http.routers.api.tls.certresolver=myresolver
  - traefik.http.routers.api.entrypoints=websecure
```

- Point your domain's A record to the server IP before starting Traefik.
- Traefik auto-renews certificates roughly 30 days before expiry — no cron job needed.
- Best practice: back up the `acme.json` file (`chmod 600`) so certs survive container recreation.

---

### Stage 4 — Redis Caching Layer

**Goal:** reduce MySQL load and speed up repeated API reads.

```yaml
redis:
  image: redis:7-alpine
  networks: [internal_net]
  command: ["redis-server", "--maxmemory", "256mb", "--maxmemory-policy", "allkeys-lru"]
```

- Implement the **cache-aside pattern** in backend code: check Redis first, fall back to MySQL, then write result back to Redis with a TTL.
- Use short TTLs (30-120s) for frequently changing data; longer TTLs for near-static data.
- Best practice: never let the app crash if Redis is down — wrap cache calls in `try/catch` and fall through to the DB.

---

### Stage 5 — Backend + Proxy Replicas (Load Balancing)

**Goal:** run two backend instances; Traefik balances traffic automatically.

```yaml
backend:
  deploy:
    replicas: 2
  labels:
    - traefik.http.services.api.loadbalancer.server.port=3000
# OR without swarm mode, duplicate the service definition:
backend-2:
  build: ./backend
  labels:
    - traefik.http.routers.api.rule=Host(`api.yourdomain.com`)
    - traefik.http.services.api.loadbalancer.server.port=3000
```

- If not using Swarm, simplest approach is duplicating the service block with a different `container_name` and the same Traefik router labels — Traefik load-balances any containers matching the same service name automatically.
- Keep backend stateless (no local session storage) so any replica can serve any request.

---

### Stage 6 — API Security Layer

**Goal:** protect the API at the proxy level, before requests reach the backend.

```yaml
labels:
  - traefik.http.middlewares.api-key.headers.customrequestheaders.X-API-KEY=REQUIRED
  - traefik.http.middlewares.rl.ratelimit.average=50
  - traefik.http.middlewares.rl.ratelimit.burst=100
  - traefik.http.middlewares.block-bad-ips.ipallowlist.sourcerange=203.0.113.0/24
  - traefik.http.routers.api.middlewares=api-key,rl,block-bad-ips
```

- API Key validation is best done via a `forwardAuth` middleware pointing to a tiny auth-check service, or validated inside the backend itself if simplicity is preferred.
- Rate limiting values (average/burst) should match realistic traffic; tune after load testing (Stage 12).
- Maintain a deny-list file mounted as a volume so blocking IPs does not require rebuilding the image.

---

### Stage 7 — Centralized Logging (Loki + Promtail + Grafana)

**Why Loki over Fluentd?** Loki integrates directly with Grafana, uses lightweight label-based indexing (cheaper than full-text), and needs almost no custom parsing config to get started.

```yaml
loki:
  image: grafana/loki:latest
  networks: [internal_net]

promtail:
  image: grafana/promtail:latest
  volumes:
    - /var/lib/docker/containers:/var/lib/docker/containers:ro
    - /var/run/docker.sock:/var/run/docker.sock:ro
  networks: [internal_net]
```

- Promtail auto-discovers all container logs via the Docker socket — no per-service logging config needed.
- Add Loki as a data source in the existing Grafana instance to unify metrics + logs in one dashboard.

---

### Stage 8 — Automated MySQL Backup

**Goal:** periodic, timestamped backups on a separate volume.

```yaml
db-backup:
  image: mysql:8
  networks: [internal_net]
  volumes:
    - db_backups:/backups
  entrypoint: >
    sh -c "while true; do
      mysqldump -h db -u root -p$$MYSQL_ROOT_PASSWORD alldb > /backups/backup-$$(date +%F_%H-%M).sql;
      sleep 86400;
    done"
volumes:
  db_backups:
```

- Store backups on a dedicated named volume (`db_backups`), never inside the DB container's own volume.
- Best practice: add a retention cleanup step (e.g. delete backups older than 7 days) to avoid unbounded disk growth.

---

### Stage 9 — Alerting on the Monitoring Layer

**Goal:** extend the existing Prometheus setup with Alertmanager and concrete alert rules.

```yaml
groups:
  - name: system-alerts
    rules:
      - alert: HighAPILatency
        expr: http_request_duration_seconds > 1
      - alert: HighDBLoad
        expr: mysql_global_status_threads_running > 20
      - alert: ContainerDown
        expr: up == 0
      - alert: HighMemoryUsage
        expr: (container_memory_usage_bytes / container_spec_memory_limit_bytes) > 0.9
      - alert: SSLExpiringSoon
        expr: probe_ssl_earliest_cert_expiry - time() < 7 * 86400
```

- Add an `alertmanager` container and route alerts to email/Slack/Telegram.
- Use `cadvisor` or `node-exporter` (likely already partly wired via `monitoring-stack.yml`) as the metrics source.

---

### Stage 10 — Image Versioning

**Goal:** clear, traceable tags for every component.

- Use semantic tags: `api:v2`, `frontend:v2`, `db:v2` (or with commit SHA suffix for reproducibility).
- Update `compose.yml` to reference the new tags, then rebuild only the changed service.
- Best practice: tag with both a major version (v2) and a date-based suffix (v2-20240731) for hotfixes.

---

### Stage 11 — MySQL Failover (Simple)

**Goal:** automatic switch to a standby DB if the primary fails.

- Configure master-slave replication in the MySQL image startup scripts (or an init SQL file).
- The backend (or a tiny proxy container) should check DB health and switch the connection string to `db-replica` if `db` is unhealthy.
- For a more robust approach, use ProxySQL or a connection pool library that supports failover.
- Add a `db-replica` service with read-only mode and health checks.

---

### Stage 12 — Load Testing Under High Load

**Goal:** validate the entire stack under stress and tune the limits.

- Use `k6` or `locust` to simulate 100–500 concurrent users hitting the API.
- Monitor Grafana dashboards for CPU/Memory, DB threads, cache hit rate, and 5xx error rate.
- Tune rate limits, Redis TTLs, and replica counts based on observed bottlenecks.
- Verify that alerts fire correctly (e.g. HighAPILatency, HighDBLoad).

---

## 5. Verification Checklist (Per Stage)

- **Stage 1:** `docker network inspect internal_net` shows only expected services; frontend cannot reach db directly.
- **Stage 2:** Traefik dashboard at `:8080` shows `api.yourdomain.com` router; requests are routed.
- **Stage 3:** `curl -I https://api.yourdomain.com` returns 200 with valid TLS; certificate auto-renews.
- **Stage 4:** second identical API call hits Redis (cache hit); DB load drops.
- **Stage 5:** two backend containers visible in Traefik; requests round-robin between them.
- **Stage 6:** requests without valid API key are rejected; rate limit enforced; blocked IPs get 403.
- **Stage 7:** Loki data source in Grafana shows logs from all containers; filtering by label works.
- **Stage 8:** backup volume contains daily SQL dumps with timestamps.
- **Stage 9:** Alertmanager shows alerts firing for simulated high latency / memory usage.
- **Stage 10:** `docker images` shows `api:v2`, `frontend:v2`, `db:v2` tags.
- **Stage 11:** killing `db` container causes backend to reconnect to `db-replica` without user-visible error.
- **Stage 12:** under load, no 5xx spikes; dashboards show expected resource usage; alerts fire appropriately.

---

## 6. Risk Mitigation & Rollback

- Always test each stage locally with `docker compose up` before pushing to production.
- Keep the original `compose.yml` intact on a separate branch; never force-push changes.
- Use named volumes for all persistent data (`db_data`, `redis_data`, `db_backups`, `acme.json`) to survive container recreation.
- For each stage, document the expected behavior and a rollback step (e.g. "revert to previous compose.yml and restart").

---

## 7. Final Notes

This plan is intentionally incremental and branch-based: you can stop after any stage and still have a working system. The repo structure you already have is perfect for this — no need to start from scratch. Follow the order strictly, test each stage, and you will end up with a near-production-ready stack.

---

*Generated: 2026-07-31 | Author: AI Assistant*
