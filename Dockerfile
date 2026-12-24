FROM node:26.13.1-alpine3.23 AS build
RUN npm install -g pnpm@11.9.0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
ARG VITE_MOCK_MODE
ARG VITE_API_BASE_URL
ARG VITE_WS_URL
ARG VITE_ASSETS_BASE_URL
ARG VITE_AUTH_URL
ARG VITE_DASHBOARD_URL
ARG VITE_WEB_URL
ARG VITE_VERSION
ENV VITE_MOCK_MODE=$VITE_MOCK_MODE \
    VITE_API_BASE_URL=$VITE_API_BASE_URL \
    VITE_WS_URL=$VITE_WS_URL \
    VITE_ASSETS_BASE_URL=$VITE_ASSETS_BASE_URL \
    VITE_AUTH_URL=$VITE_AUTH_URL \
    VITE_DASHBOARD_URL=$VITE_DASHBOARD_URL \
    VITE_WEB_URL=$VITE_WEB_URL \
    VITE_VERSION=$VITE_VERSION
RUN pnpm build

# Not in the build stage: CI builds that one without the assets context.
FROM node:26.13.1-alpine3.23 AS station
COPY --from=assets dist /in
COPY vite-plugins/packStation.ts /
RUN find /in -name .DS_Store -delete && node /packStation.ts /in /out

FROM alpine:3.23.3
RUN apk add --no-cache busybox-extras && adduser -D -H -u 10001 web
COPY --from=build --chown=web /app/dist /www
COPY --from=station --chown=web /out /www/assets
COPY httpd.conf /etc/httpd.conf
COPY start.sh /start.sh
RUN find /www -name .DS_Store -delete
USER web
EXPOSE 5174
CMD ["/start.sh"]
