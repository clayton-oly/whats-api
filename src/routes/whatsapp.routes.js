const express = require('express');
const controller = require('../controllers/whatsapp.controller');

const router = express.Router();

router.get('/status', controller.getStatus);
router.get('/qr', controller.getQr);
router.get('/qr/image', controller.getQrImage);
router.get('/photo/:phone', controller.getProfilePhoto);
router.post('/logout', controller.logout);
router.post('/reconnect', controller.reconnect);

module.exports = router;
