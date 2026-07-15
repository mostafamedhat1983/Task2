# Task Manager

A containerized full-stack task management application built with Docker Compose. It includes a Node.js/Express REST API, a static HTML/Nginx frontend, a MySQL database, an Nginx reverse proxy, and an optional monitoring stack with Prometheus, Grafana, and cAdvisor.

---

## Architecture

```text
Browser
  │
  └──► Nginx Proxy (:80)
          ├──► Frontend (Nginx + static files)
          └──► Backend (Node.js/Express :3000)
                    └──► MySQL Database
```

The application uses two isolated Docker networks:

- **front-network**: connects proxy, frontend, and backend
- **back-network**: connects backend and database

---

## Services

| Service    | Image / Build  | Port | Description |
|------------|----------------|------|-------------|
| `frontend` | `./frontend`   | —    | Static HTML served by Nginx |
| `backend`  | `./backend`    | 3000 | Express REST API |
| `db`       | `./db`         | —    | MySQL database |
| `proxy`    | `nginx:alpine` | 80   | Reverse proxy |

### Monitoring Stack

| Service      | Image                       | Port | Description |
|--------------|-----------------------------|------|-------------|
| `cadvisor`   | `gcr.io/cadvisor/cadvisor`  | 8080 | Container metrics |
| `prometheus` | `prom/prometheus`           | 9090 | Metrics collection |
| `grafana`    | `grafana/grafana`           | 3001 | Metrics dashboards |

---

## Prerequisites

- Docker
- Docker Compose v2

---

## Getting Started

### 1. Clone the repository

```bash
git clone https://github.com/mostafamedhat1983/Task2.git
cd Task2
```

### 2. Start the application

```bash
docker compose up -d --build
```

The app will be available at `http://localhost`.

### 3. Start monitoring

```bash
docker compose -f monitoring-stack.yml up -d
```

Available endpoints:

- Grafana: `http://localhost:3001`
- Prometheus: `http://localhost:9090`
- cAdvisor: `http://localhost:8080`

Default Grafana credentials:

```text
admin / admin
```

### 4. Stop the application

```bash
docker compose down
docker compose -f monitoring-stack.yml down
```

To also remove the persistent database volume:

```bash
docker compose down -v
```

---

## API Reference

Base URL: `http://localhost/api`

| Method | Endpoint         | Description | Body |
|--------|------------------|-------------|------|
| `GET`  | `/api/tasks`     | List tasks  | — |
| `POST` | `/api/tasks`     | Create task | `{ "title": "..." }` |
| `DELETE` | `/api/tasks/:id` | Delete task | — |

### Example

```bash
curl -X POST http://localhost/api/tasks \
  -H "Content-Type: application/json" \
  -d '{"title":"My first task"}'

curl http://localhost/api/tasks

curl -X DELETE http://localhost/api/tasks/1
```

---

## Healthchecks

The main services include healthchecks to confirm they are running and ready:

- `frontend`: `pidof nginx`
- `backend`: `wget --spider http://127.0.0.1:3000/`
- `db`: `mysqladmin ping -h localhost -prootpass`
- `proxy`: `pidof nginx`

Verify with:

```bash
docker inspect --format='{{.Name}} -> {{.State.Health.Status}}' frontend backend db proxy
```

---

## Resource Limits

Resource limits were chosen based on measurement, not guesswork.

The app was deployed first, then the monitoring stack was started. After that, high load was simulated against the app and CPU/RAM usage was monitored. The final limits were set at about 20% to 30% above the highest observed usage to leave safe headroom.

| Service    | CPU (limit) | Memory (limit) |
|------------|-------------|----------------|
| frontend   | 0.50        | 20 MB |
| backend    | 0.50        | 75 MB |
| db         | 1.00        | 600 MB |
| proxy      | 0.50        | 75 MB |

---

## Restart Policies

All core services use `restart: unless-stopped`.

This was selected because the services are long-running and should restart automatically after crashes or daemon restart, while still respecting manual stops during maintenance.

---

## Log Drivers

- `frontend`, `backend`, `proxy`: `json-file` with rotation, easy to inspect during development and troubleshooting
- `db`: `local` with rotation, more efficient for steady database log output

---

## Manual Crash Test

The backend restart behavior was tested by killing the main application process inside the container:

```bash
docker exec -it backend sh
ps
kill -9 18
docker ps -a
```

Expected result: the backend container restarts automatically and returns to a healthy state.

---

## Monitoring

The monitoring stack is used to observe:

- container CPU and memory usage
- container state
- API behavior during runtime
- database behavior during runtime

---

## Project Structure

```text
Task2/
├── backend/
│   ├── Dockerfile
│   ├── index.js
│   └── package.json
├── frontend/
│   └── Dockerfile
├── db/
│   └── Dockerfile
├── proxy/
│   └── default.conf
├── compose.yml
├── monitoring-stack.yml
└── prometheus.yml
```

---

## License

This project is licensed under the MIT License. See `LICENSE` for details.
