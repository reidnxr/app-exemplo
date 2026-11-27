# MODELO (guia FGR): site estatico (site/) no Coolify do Hydra.
# Coolify -> Application -> Build Pack: Dockerfile -> Port: 80
# O login Microsoft e o do Auth do Lab: nao ha servidor nem segredo no container.
FROM nginx:1.27-alpine

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY site/ /usr/share/nginx/html/

EXPOSE 80
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1/ >/dev/null || exit 1
