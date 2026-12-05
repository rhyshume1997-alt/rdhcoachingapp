FROM postgres:16-alpine
RUN apk add --no-cache age
COPY backup.sh /backup.sh
ENTRYPOINT ["/bin/sh", "/backup.sh"]
