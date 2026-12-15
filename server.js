const express = require('express');
const axios = require('axios');
const cors = require('cors');
const path = require('path');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(__dirname));

const {
  CONSUMER_KEY,
  CONSUMER_SECRET,
  PASSKEY,
  SHORTCODE = '174379',
  CALLBACK_URL,
  DARAJA_BASE = 'https://sandbox.safaricom.co.ke'
} = process.env;

const payments = {};

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

async function getToken() {
  const auth = Buffer.from(`${CONSUMER_KEY}:${CONSUMER_SECRET}`).toString('base64');
  const { data } = await axios.get(
    `${DARAJA_BASE}/oauth/v1/generate?grant_type=client_credentials`,
    { headers: { Authorization: `Basic ${auth}` } }
  );
  return data.access_token;
}

app.post('/api/deposit', async (req, res) => {
  try {
    let { phone, amount } = req.body;
    phone = String(phone).replace(/\D/g, '');
    if (phone.startsWith('0')) phone = '254' + phone.slice(1);
    if (phone.startsWith('7') || phone.startsWith('1')) phone = '254' + phone;
    amount = Math.round(Number(amount));

    if (!/^254[17]\d{8}$/.test(phone) || !amount || amount < 1) {
      return res.status(400).json({ error: 'Namba au amount si sahihi' });
    }

    const now = new Date();
    const pad = n => String(n).padStart(2, '0');
    const timestamp =
      now.getFullYear().toString() + pad(now.getMonth() + 1) + pad(now.getDate()) +
      pad(now.getHours()) + pad(now.getMinutes()) + pad(now.getSeconds());

    const password = Buffer.from(`${SHORTCODE}${PASSKEY}${timestamp}`).toString('base64');
    const token = await getToken();

    const { data } = await axios.post(
      `${DARAJA_BASE}/mpesa/stkpush/v1/processrequest`,
      {
        BusinessShortCode: SHORTCODE,
        Password: password,
        Timestamp: timestamp,
        TransactionType: 'CustomerPayBillOnline',
        Amount: amount,
        PartyA: phone,
        PartyB: SHORTCODE,
        PhoneNumber: phone,
        CallBackURL: CALLBACK_URL,
        AccountReference: 'CranckyFx',
        TransactionDesc: 'Deposit CranckyFx'
      },
      { headers: { Authorization: `Bearer ${token}` } }
    );

    payments[data.CheckoutRequestID] = { status: 'pending', phone, amount };
    res.json({ message: 'STK Push imetumwa, weka PIN kwa simu', checkoutId: data.CheckoutRequestID });
  } catch (e) {
    console.log(e.response?.data || e.message);
    res.status(500).json({ error: 'STK Push imefeli', details: e.response?.data || e.message });
  }
});

app.post('/callback', (req, res) => {
  console.log(JSON.stringify(req.body));
  const cb = req.body?.Body?.stkCallback;
  if (cb) {
    payments[cb.CheckoutRequestID] = {
      status: cb.ResultCode === 0 ? 'success' : 'failed',
      resultDesc: cb.ResultDesc
    };
  }
  res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
});

app.get('/api/status/:id', (req, res) => {
  res.json(payments[req.params.id] || { status: 'pending' });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log('Server running on', PORT));