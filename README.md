# Task Manager

A containerized full-stack task management application built with Docker Compose. It features a Node.js/Express REST API, a static HTML/Nginx frontend, a MySQL database, an Nginx reverse proxy, and an optional monitoring stack (Prometheus + Grafana + cAdvisor).

---

## Architecture

```
Browser
  │
  └──► Nginx Proxy (:80)
          ├──► Frontend (Nginx + static files)
          └──► Backend (Node.js/Express :3000)
                    └──► MySQL Database
```

The application uses two isolated Docker networks:
- **front-network** — connects the proxy, frontend, and backend
- **back-network** — connects the backend and the database

---

## Services

| Service    | Image / Build     | Port  | Description                        |
|------------|-------------------|-------|------------------------------------|
| `frontend` | `./frontend`      | —     | Static HTML served by Nginx        |
| `backend`  | `./backend`       | 3000  | Express REST API                   |
| `db`       | `./db`            | —     | MySQL database                     |
| `proxy`    | `nginx:alpine`    | 80    | Reverse proxy (public entry point) |

### Monitoring Stack (optional)

| Service      | Image                          | Port  | Description                    |
|--------------|-------------------------------|-------|--------------------------------|
| `cadvisor`   | `gcr.io/cadvisor/cadvisor`    | 8080  | Container resource metrics     |
| `prometheus` | `prom/prometheus`             | 9090  | Metrics collection & storage   |
| `grafana`    | `grafana/grafana`             | 3001  | Metrics visualization dashboard|

---

## Prerequisites

- [Docker](https://docs.docker.com/get-docker/) ≥ 20.10
- [Docker Compose](https://docs.docker.com/compose/) v2 (included with Docker Desktop)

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

The app will be available at **http://localhost**.

> The proxy waits for both `frontend` and `backend` to pass their health checks before starting, so the app will be ready within ~30–60 seconds.

### 3. (Optional) Start the monitoring stack

```bash
docker compose -f monitoring-stack.yml up -d
```

| Dashboard  | URL                    |
|------------|------------------------|
| Grafana    | http://localhost:3001  |
| Prometheus | http://localhost:9090  |
| cAdvisor   | http://localhost:8080  |

Default Grafana credentials: `admin / admin`

### 4. Stop the application

```bash
# Stop app
docker compose down

# Stop monitoring stack
docker compose -f monitoring-stack.yml down
```

To also remove the persistent database volume:

```bash
docker compose down -v
```

---

## API Reference

Base URL: `http://localhost/api`

| Method   | Endpoint        | Description         | Body               |
|----------|-----------------|---------------------|--------------------|
| `GET`    | `/api/tasks`    | List all tasks      | —                  |
| `POST`   | `/api/tasks`    | Create a new task   | `{ "title": "..." }` |
| `DELETE` | `/api/tasks/:id`| Delete a task by ID | —                  |

### Example

```bash
# Create a task
curl -X POST http://localhost/api/tasks \
  -H "Content-Type: application/json" \
  -d '{"title": "My first task"}'

# List tasks
curl http://localhost/api/tasks

# Delete a task
curl -X DELETE http://localhost/api/tasks/1
```

---

## Project Structure

```
Task2/
├── backend/
│   ├── Dockerfile
│   ├── index.js          # Express REST API
│   └── package.json
├── frontend/
│   └── Dockerfile        # Static HTML served via Nginx
├── db/
│   └── Dockerfile        # MySQL with pre-configured schema
├── proxy/
│   └── default.conf      # Nginx reverse proxy config
├── compose.yml           # Main application stack
├── monitoring-stack.yml  # Optional monitoring stack
└── prometheus.yml        # Prometheus scrape config
```

---

## Resource Limits

Each service has CPU and memory limits defined in `compose.yml` to prevent resource exhaustion:

| Service    | CPU (limit) | Memory (limit) |
|------------|-------------|----------------|
| frontend   | 0.50        | 20 MB          |
| backend    | 0.50        | 75 MB          |
| db         | 1.00        | 600 MB         |
| proxy      | 0.50        | 75 MB          |

---

## License

This project is licensed under the MIT License. See [LICENSE](LICENSE) for details.
