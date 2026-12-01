FROM docker.io/library/node:24-alpine AS build
WORKDIR /src/ui
ARG SOURCE_DATE_EPOCH
COPY ui/package.json ui/package-lock.json ./
RUN npm ci
COPY ui/ ./
COPY VERSION /src/VERSION
COPY docs/osm-resumable-rebuild.md /src/docs/osm-resumable-rebuild.md
RUN npm run build

FROM docker.io/nginxinc/nginx-unprivileged:1.29-alpine
COPY ui/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /src/ui/dist /usr/share/nginx/html
COPY --from=build /src/ui/node_modules/@fontsource-variable/atkinson-hyperlegible-next/LICENSE /usr/share/licenses/workouts-explorer/atkinson-hyperlegible-next-OFL-1.1.txt
USER 101:101
EXPOSE 8080
