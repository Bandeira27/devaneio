# Imagem do servidor do Devaneio (app e API na mesma porta). Ver docs/servidor-em-conteiner.md.
#
#   podman build -t localhost/devaneio:latest .
#
# Etapa 1: constrói o app Angular. Só precisa de frontend/app e dos tipos do contrato em frontend/src.
FROM docker.io/library/node:24-slim AS web
WORKDIR /build/frontend/app
COPY frontend/app/package.json frontend/app/package-lock.json ./
RUN npm ci
COPY frontend/app/ ./
COPY frontend/src/ ../src/
RUN npm run build

# Etapa 2: o servidor. Python da biblioteca, sem compilador e sem a pasta de testes.
FROM docker.io/library/python:3.12-slim
ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

COPY backend/pyproject.toml /src/backend/pyproject.toml
COPY backend/src/ /src/backend/src/
RUN pip install /src/backend && rm -rf /src

COPY campaigns/ /app/campaigns/
COPY --from=web /build/frontend/app/dist/devaneio/browser/ /app/web/

# Usuário sem privilégios, dono só de /dados (o servidor recusa pasta de outro dono).
RUN useradd --uid 10001 --no-create-home --shell /usr/sbin/nologin devaneio \
    && mkdir /dados \
    && chown devaneio:devaneio /dados \
    && chmod 0700 /dados
USER devaneio
VOLUME /dados
EXPOSE 8765

# O servidor só trata SIGINT: com SIGTERM o processo morreria sem fechar o banco. Rode com --init.
STOPSIGNAL SIGINT
ENTRYPOINT ["devaneio"]
CMD ["--proxy-https", "--sem-editor", "--sem-navegador", "--dados", "/dados", "--backup-dir", "/dados/backups", "--campanhas", "/app/campaigns", "--web", "/app/web"]
