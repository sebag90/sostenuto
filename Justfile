set shell := ["bash", "-cu"]

default:
    just --list

[group('stack')]
up:
    podman rm -f sostenuto-frontend sostenuto-backend 2>/dev/null || true
    podman kube play --replace dev-stack.yaml
    mkdir -p auth
    podman run --rm -v ./auth:/auth:z docker.io/library/httpd:2.4 sh -c "if [ -f /auth/htpasswd ]; then /usr/local/apache2/bin/htpasswd -b /auth/htpasswd admin admin; else /usr/local/apache2/bin/htpasswd -bc /auth/htpasswd admin admin; fi"
    just backend
    just frontend

[group('stack')]
down:
    podman rm -f sostenuto-frontend sostenuto-backend 2>/dev/null || true
    podman kube down dev-stack.yaml

[group('dev')]
backend:
    mkdir -p data auth static
    podman run -d --rm --name sostenuto-backend \
        --network host \
        -v ./backend:/app:z \
        -v ./data:/data:z \
        -v ./auth:/auth:z \
        -v ./static:/static:ro,z \
        -e DATA_DIR=/data \
        -e HTPASSWD_FILE=/auth/htpasswd \
        -e STATIC_DIR=/static \
        -e DATABASE_URL=postgresql+psycopg://dev:dev@127.0.0.1:5432/app \
        python:3.13-slim \
        sh -c "cd /app && pip install -q -r requirements.txt && uvicorn app.main:app --host 0.0.0.0 --port 8000"

[group('dev')]
frontend:
    podman run -d --rm --name sostenuto-frontend \
        -p 8080:5173 \
        -v ./frontend:/app:z \
        -w /app \
        -e VITE_API_PROXY=http://host.containers.internal:8000 \
        node:22 \
        sh -c "npm install --no-audit --no-fund && npm run dev"
