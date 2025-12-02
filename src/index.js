const express = require('express');

const app = express();
const PORT = process.env.PORT || 3000;

app.get('/', (_req, res) => {
  res.json({
    message: 'Hello from ArgoCD demo service',
    timestamp: new Date().toISOString(),
  });
});

app.get('/healthz', (_req, res) => {
  res.status(200).send('ok');
});

app.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
});

