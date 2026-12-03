FROM eclipse-temurin:21-jdk-alpine

WORKDIR /app

COPY backend ./backend
COPY frontend ./frontend

RUN mkdir -p /app/backend/out /app/backend/data /app/backend/uploads \
    && find /app/backend/src -name "*.java" > /tmp/sources.txt \
    && javac -encoding UTF-8 -d /app/backend/out @/tmp/sources.txt \
    && rm /tmp/sources.txt

ENV BATCHNOTES_FRONTEND_DIR=/app/frontend
EXPOSE 8080

CMD ["java", "-cp", "/app/backend/out", "com.batchnotes.BatchNotesServer"]
