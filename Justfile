set shell := ["bash", "-cu"]

default:
    just --list

[group('stack')]
up:
    podman rm -f sostenuto sostenuto-backend sostenuto-frontend 2>/dev/null || true
    podman kube play --replace dev-stack.yaml
    mkdir -p auth
    podman run --rm -v ./auth:/auth:z docker.io/library/httpd:2.4 sh -c "if [ -f /auth/htpasswd ]; then /usr/local/apache2/bin/htpasswd -b /auth/htpasswd admin admin; else /usr/local/apache2/bin/htpasswd -bc /auth/htpasswd admin admin; fi"
    just backend

[group('stack')]
down:
    podman rm -f sostenuto  2>/dev/null || true
    podman kube down dev-stack.yaml

[group('dev')]
backend:
    mkdir -p data auth
    podman build -f Containerfile -t sostenuto:dev .
    podman run -d --rm --name sostenuto \
        --network host \
        -v ./data:/data:z \
        -v ./auth:/auth:z \
        -e DATA_DIR=/data \
        -e HTPASSWD_FILE=/auth/htpasswd \
        -e DATABASE_URL=postgresql+psycopg://dev:dev@127.0.0.1:5432/app \
        sostenuto:dev \
        uvicorn app.main:app --host 0.0.0.0 --port 8080
