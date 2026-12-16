const config = require('./config');
const { createApp, ensureInitialized } = require('./app');

async function start() {
  await ensureInitialized(config.dbPath);
  const app = createApp({ dbPath: config.dbPath });

  app.listen(config.port, () => {
    console.log(
      `Mohandas Event Management System running at http://localhost:${config.port}`
    );
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
