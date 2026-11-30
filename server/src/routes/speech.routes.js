const express = require('express');
const { typedInputFallback } = require('../speech/stt-adapter.interface');

function createSpeechRouter({ sttAdapter } = {}) {
  const router = express.Router();
  router.get('/speech/capabilities', (_request, response) => {
    const capabilities = sttAdapter?.capabilities
      ? sttAdapter.capabilities()
      : typedInputFallback();
    response.status(200).json({ success: true, data: capabilities });
  });
  return router;
}

module.exports = { createSpeechRouter };
