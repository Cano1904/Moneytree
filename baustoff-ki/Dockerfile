# Emca: Oberfläche bauen und Server starten
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production PORT=3000 DATA_DIR=/daten
COPY --from=build /app ./
RUN mkdir -p /daten && chown node /daten
USER node
# Kunden, LVs, Preise und PDFs liegen hier – immer als dauerhaftes Laufwerk einbinden
VOLUME /daten
EXPOSE 3000
HEALTHCHECK CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "--no-warnings", "server/index.js"]
