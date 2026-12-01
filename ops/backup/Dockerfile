FROM alpine:3.20

RUN apk add --no-cache postgresql16-client age aws-cli curl bash

WORKDIR /app
COPY backup-r2.sh /app/backup-r2.sh
RUN chmod +x /app/backup-r2.sh

ENTRYPOINT ["/app/backup-r2.sh"]
