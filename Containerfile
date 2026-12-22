# Imagem do servidor do Devaneio (app e API na mesma porta). Ver docs/servidor-em-conteiner.md.
#
#   podman build -t localhost/devaneio:latest .
#
# Etapa 1: constrói o app Angular. Só precisa de frontend/app e dos tipos do contrato em frontend/src.
FROM docker.io/library/node:24-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS web
WORKDIR /build/frontend/app
COPY frontend/app/package.json frontend/app/package-lock.json ./
RUN npm ci
COPY frontend/app/ ./
COPY frontend/src/ ../src/
RUN npm run build

# Etapa 2: o servidor. Python da biblioteca, sem compilador e sem a pasta de testes.
FROM docker.io/library/python:3.12-slim@sha256:d348349087e79cfc52b4a3eda389c62ff9cee8f71f01cafb9e0f4e3e7eb70c14
ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

# Dependências primeiro, numa camada que só muda com as versões travadas. Cada pacote é conferido pelo hash; o
# backend de build também entra aqui, para o passo seguinte rodar sem rede e sem isolamento.
COPY backend/requirements-image.txt /tmp/requisitos.txt
RUN pip install --require-hashes -r /tmp/requisitos.txt && rm /tmp/requisitos.txt
COPY backend/pyproject.toml /src/backend/pyproject.toml
COPY backend/src/ /src/backend/src/
RUN pip install --no-deps --no-build-isolation /src/backend && rm -rf /src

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
CMD ["--proxy-https", "--sem-editor", "--sem-navegador", "--dados", "/dados", "--backup-dir", "/dados/backups", "--campanhas", "/app/campaigns", "--web", "/app/web", "--teto-llm-dia", "500"]
