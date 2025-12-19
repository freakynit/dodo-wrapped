import axios from 'axios';
import fs from 'fs';
import { withRetry } from './utils.js';

export class Customers {
  _apiKey;
  _baseUrl = 'https://live.dodopayments.com';

  constructor(apiKey) {
    if (!apiKey) throw new Error('API Key is mandatory to initialize DodoPayments');
    this._apiKey = apiKey;
  }

  /**
   * Generates the year-end "Wrapped" JSON insights for Customers & Wallets.
   * @param {Object} options
   */
  async getWrapped(options = {}) {
    console.log(`options: ${JSON.stringify(options, null, 2)}`);
    const { maxTries = 3, page_size = 100, limit_wallet_analysis = 50, mocked = false } = options;

    if(mocked) return JSON.parse(fs.readFileSync('./sample_outputs/customers.json'));

    // 1. Fetch the base Customer List
    const fetchCustomers = () =>
      axios.get(`${this._baseUrl}/customers`, {
        params: { page_size },
        headers: { Authorization: `Bearer ${this._apiKey}` }
      });

    try {
      const response = await withRetry(fetchCustomers, maxTries);
      const customers = response.data.items || [];

      // 2. Fetch Wallet data for customers (Concurrent batching to respect API limits)
      // We limit this to the first N customers to avoid timeouts in this example, 
      // but in production, you'd iterate all.
      const customersWithWallets = await this._enrichWithWalletData(
        customers.slice(0, limit_wallet_analysis), 
        maxTries
      );

      return this._processInsights(customers, customersWithWallets);
    } catch (error) {
      console.error('Failed to generate Dodo Customer Wrapped:', error.message);
      throw error;
    }
  }

  /**
   * Helper to fetch wallet balances for a list of customers concurrently
   */
  async _enrichWithWalletData(customers, maxTries) {
    const enriched = [];
    const batchSize = 5; // Process 5 requests at a time

    for (let i = 0; i < customers.length; i += batchSize) {
      const batch = customers.slice(i, i + batchSize);
      const promises = batch.map(async (customer) => {
        try {
            const res = await axios.get(
            `${this._baseUrl}/customers/${customer.customer_id}/wallets`,
            { headers: { Authorization: `Bearer ${this._apiKey}` } }
            );
            return { ...customer, walletData: res.data };
        } catch (e) {
            // If wallet fetch fails, return customer without wallet data
            return { ...customer, walletData: null };
        }
      });
      
      const results = await Promise.all(promises);
      enriched.push(...results);
    }
    return enriched;
  }

  _processInsights(allCustomers, customersWithWallets) {
    // --- Metric Containers ---
    const emailDomains = {};
    const signupMonthMap = {};
    const currencyExposure = new Set();
    
    let totalWalletHoldingsUSD = 0;
    let customersWithZeroBalance = 0;
    
    // Trackers for Superlatives
    let oldestCustomer = null;
    let newestCustomer = null;
    let richestCustomer = null; // "The Whale"
    let mostDiverseHolder = null; // "The Traveler" (Most currencies)

    // --- 1. General Customer Analysis (Growth & Demographics) ---
    for (const customer of allCustomers) {
      const { created_at, email } = customer;
      const createdDate = new Date(created_at);

      // Track Oldest/Newest
      if (!oldestCustomer || createdDate < new Date(oldestCustomer.created_at)) {
        oldestCustomer = customer;
      }
      if (!newestCustomer || createdDate > new Date(newestCustomer.created_at)) {
        newestCustomer = customer;
      }

      // Track Sign-up Seasonality
      const month = createdDate.toLocaleString('default', { month: 'long' });
      signupMonthMap[month] = (signupMonthMap[month] || 0) + 1;

      // Track Email Provider (Tech vs Consumer)
      if (email) {
        const domain = email.split('@')[1];
        if (domain) {
            emailDomains[domain] = (emailDomains[domain] || 0) + 1;
        }
      }
    }

    // --- 2. Wallet Analysis (Financials) ---
    for (const c of customersWithWallets) {
      if (!c.walletData) continue;

      const { total_balance_usd, items: wallets = [] } = c.walletData;

      // Aggregate Total Float/Holdings
      totalWalletHoldingsUSD += total_balance_usd || 0;

      if (total_balance_usd === 0) customersWithZeroBalance++;

      // Find "The Whale" (Highest balance)
      if (!richestCustomer || total_balance_usd > richestCustomer.total_balance) {
        richestCustomer = {
            ...c,
            total_balance: total_balance_usd
        };
      }

      // Analyze Currency Diversity
      const customerCurrencies = wallets.map(w => w.currency);
      customerCurrencies.forEach(curr => currencyExposure.add(curr));

      // Find "The Traveler"
      if (!mostDiverseHolder || customerCurrencies.length > mostDiverseHolder.currency_count) {
        mostDiverseHolder = {
            ...c,
            currency_count: customerCurrencies.length
        };
      }
    }

    // --- Sorting & Calculations ---
    const topMonth = Object.keys(signupMonthMap).reduce((a, b) => 
      signupMonthMap[a] > signupMonthMap[b] ? a : b, null
    );

    const sortedDomains = Object.entries(emailDomains)
        .sort(([,a], [,b]) => b - a)
        .slice(0, 3)
        .map(([domain]) => domain);

    const activeWalletUsers = customersWithWallets.length - customersWithZeroBalance;

    return {
      customers: {
        summary: {
          total_customers: allCustomers.length,
          total_user_balance_held_usd: totalWalletHoldingsUSD,
          active_wallet_users: activeWalletUsers,
          global_currency_reach: currencyExposure.size,
        },

        growth_pulse: {
          busiest_month: topMonth,
          insight_text: topMonth 
            ? `Your platform was buzzing in ${topMonth} with peak sign-ups.`
            : 'Steady growth throughout the year.',
          newest_member: newestCustomer ? {
            name: newestCustomer.name,
            joined: newestCustomer.created_at
          } : null
        },

        demographics: {
          top_email_domains: sortedDomains,
          insight_text: sortedDomains.includes('gmail.com') 
            ? 'You have a strong consumer base.' 
            : 'You are attracting business/enterprise domains.'
        },

        superlatives: {
          the_og: oldestCustomer && {
            name: oldestCustomer.name,
            joined: oldestCustomer.created_at,
            title: "The Founding Member",
            insight_text: "They've been with you since the beginning."
          },
          the_whale: richestCustomer && {
            name: richestCustomer.name,
            balance_usd: richestCustomer.total_balance,
            title: "The Diamond Hands",
            insight_text: "The customer holding the most value in their wallet."
          },
          the_explorer: mostDiverseHolder && {
            name: mostDiverseHolder.name,
            currencies_held: mostDiverseHolder.currency_count,
            title: "The Global Citizen",
            insight_text: `Ready to spend in ${mostDiverseHolder.currency_count} different currencies.`
          }
        },

        wallet_health: {
            zero_balance_rate: customersWithWallets.length > 0 
                ? Number((customersWithZeroBalance / customersWithWallets.length).toFixed(2)) 
                : 0,
            insight_text: (customersWithZeroBalance / customersWithWallets.length) > 0.5 
                ? "Most users treat their wallets as pass-throughs." 
                : "Users trust your platform to store value."
        }
      }
    };
  }
}
