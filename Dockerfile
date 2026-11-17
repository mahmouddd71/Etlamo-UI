FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production \
    WEDDO_HOST=0.0.0.0 \
    PORT=4173 \
    WEDDO_DB_PATH=/data/weddo.sqlite \
    WEDDO_MAIL_MODE=disabled \
    WEDDO_TRUST_PROXY=false
RUN mkdir /data && chown node:node /data
COPY index.html package.json ./
COPY src ./src
COPY public ./public
COPY server ./server
COPY scripts ./scripts
USER node
VOLUME ["/data"]
EXPOSE 4173
HEALTHCHECK --interval=30s --timeout=3s --start-period=15s --retries=3 CMD ["node", "-e", "const http=require('node:http');const host=new URL(process.env.WEDDO_PUBLIC_ORIGINS.split(',')[0]).host;http.get({hostname:'127.0.0.1',port:process.env.PORT||4173,path:'/api/health',headers:{Host:host}},r=>{r.resume();process.exitCode=r.statusCode===200?0:1}).on('error',()=>{process.exitCode=1}).setTimeout(2000,function(){this.destroy();process.exitCode=1})"]
CMD ["node", "scripts/server.mjs"]
