FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY src ./src
COPY public ./public
ENV HOST=0.0.0.0 PORT=4400 DATA_PATH=/data/social-publisher.json NODE_ENV=production
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 4400
VOLUME ["/data"]
HEALTHCHECK CMD wget -qO- http://127.0.0.1:4400/health || exit 1
CMD ["node", "src/server.ts"]
