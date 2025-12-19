import 'dotenv/config'

import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';

const DODO_API_KEY = process.env.DODO_API_KEY;
if (!DODO_API_KEY) {
  throw new Error('DODO_API_KEY is mandatory to initialize DodoPayments');
}

import { Products } from './products.js';
import { Subscriptions } from './subscriptions.js';
import { Payments } from './payments.js';
import { Customers } from './customers.js';
import { Refunds } from './refunds.js';
import { DiscountsAndLicenses } from './discounts_and_licenses.js';

const products = new Products(DODO_API_KEY);
const subscriptions = new Subscriptions(DODO_API_KEY);
const payments = new Payments(DODO_API_KEY);
const customers = new Customers(DODO_API_KEY);
const refunds = new Refunds(DODO_API_KEY);
const discountsAndLicenses = new DiscountsAndLicenses(DODO_API_KEY);

const app = express();
const SERVER_PORT = process.env.SERVER_PORT || 3000;
const MOCK_DATA = process.env.MOCK_DATA === "true";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

app.use(express.static(path.join(__dirname, 'public')));

app.get('/wrapped', async (req, res) => {
  try {
    const options = { maxTries: 5, mocked: MOCK_DATA };

    const [
      productsWrapped,
      subscriptionsWrapped,
      paymentsWrapped,
      customersWrapped,
      refundsWrapped,
      discountsAndLicensesWrapped
    ] = await Promise.all([
      products.getWrapped(options),
      subscriptions.getWrapped(options),
      payments.getWrapped(options),
      customers.getWrapped(options),
      refunds.getWrapped(options),
      discountsAndLicenses.getWrapped(options)
    ]);

    res.json({
      products: productsWrapped.products,
      subscriptions: subscriptionsWrapped.subscriptions,
      payments: paymentsWrapped.payments,
      customers: customersWrapped.customers,
      refunds: refundsWrapped.refunds,
      discountsAndLicenses: discountsAndLicensesWrapped.discountsAndLicenses
    });
  } catch (err) {
    console.error('[WRAPPED_ERROR]', err);

    res.status(500).json({
      error: true,
      message: 'Failed to generate Dodo Payments Wrapped',
      details: {
        status: err.status || null,
        message: err.message || 'Unknown error'
      }
    });
  }
});

app.get((_, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(SERVER_PORT, () => {
  console.log(`🚀 Dodo Payments Wrapped running at http://localhost:${SERVER_PORT}`);
});
