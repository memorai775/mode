# オンライン対戦サーバー（ゲームのページも配信する）
FROM node:20-alpine
WORKDIR /app
COPY server/package.json server/package-lock.json server/
RUN cd server && npm ci --omit=dev
COPY index.html ./
COPY js ./js
COPY server/server.js server/
ENV PORT=3000
EXPOSE 3000
CMD ["node", "server/server.js"]
