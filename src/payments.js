import axios from 'axios';
import fs from 'fs';
import { withRetry } from './utils.js';

export class Payments {
  _apiKey;
  _baseUrl = 'https://live.dodopayments.com';

  constructor(apiKey) {
    if (!apiKey) throw new Error('API Key is mandatory to initialize DodoPayments');
    this._apiKey = apiKey;
  }

  async getWrapped(options = {}) {
    // Default larger page size to get a good dataset for the "Year"
    const { maxTries = 3, page_size = 100, created_at_gte, mocked = false } = options;

    if(mocked) return JSON.parse(fs.readFileSync('./sample_outputs/payments.json'));

    const fetchPayments = () =>
      axios.get(`${this._baseUrl}/payments`, {
        params: { 
          page_size,
          created_at_gte // Optional: allow filtering by start of year
        },
        headers: { Authorization: `Bearer ${this._apiKey}` }
      });

    try {
      const response = await withRetry(fetchPayments, maxTries);
      const payments = response.data.items || [];
      return this._processInsights(payments);
    } catch (error) {
      console.error('Failed to generate Payments Wrapped:', error.message);
      throw error;
    }
  }

  _processInsights(payments) {
    // 1. Counters and Aggregators
    const statusCount = {};
    const currencyMap = {}; // To find dominant currency
    const methodMap = {}; // Card vs Bank vs Wallets
    const countryMap = {}; // Geographic spread
    const hourlyMap = new Array(24).fill(0); // 0-23 hour buckets
    const customerSpendMap = {}; // To find the "Whale"
    
    let totalVolume = 0; // Sum of succeeded amounts
    let successCount = 0;
    let disputeCount = 0;
    let refundCount = 0;
    let digitalProductCount = 0;

    // 2. Iterate Data
    for (const p of payments) {
      const {
        status,
        total_amount,
        currency,
        created_at,
        customer,
        billing,
        payment_method_type,
        disputes,
        refunds,
        digital_products_delivered
      } = p;

      // Status Breakdown
      statusCount[status] = (statusCount[status] || 0) + 1;

      // Volume & Currency (Only count volume for succeeded to be accurate)
      if (status === 'succeeded') {
        successCount++;
        totalVolume += total_amount; // Note: Mixing currencies in raw sum, ideally normalize to one
        
        // Customer Leaderboard (The Whale)
        if (customer?.customer_id) {
          if (!customerSpendMap[customer.customer_id]) {
            customerSpendMap[customer.customer_id] = { 
              name: customer.name || 'Anonymous', 
              total: 0, 
              count: 0 
            };
          }
          customerSpendMap[customer.customer_id].total += total_amount;
          customerSpendMap[customer.customer_id].count += 1;
        }

        // Time of Day (The Golden Hour)
        const hour = new Date(created_at).getHours();
        hourlyMap[hour]++;
      }

      // Disputes & Refunds
      if (disputes && disputes.length > 0) disputeCount += disputes.length;
      if (refunds && refunds.length > 0) refundCount += refunds.length;

      // Digital Delivery
      if (digital_products_delivered) digitalProductCount++;

      // Tech Stack (Methods)
      const method = payment_method_type || 'unknown';
      methodMap[method] = (methodMap[method] || 0) + 1;

      // Geography
      if (billing?.country) {
        countryMap[billing.country] = (countryMap[billing.country] || 0) + 1;
      }
      
      // Currency distribution
      currencyMap[currency] = (currencyMap[currency] || 0) + 1;
    }

    // 3. Post-Process calculations
    const total = payments.length;
    
    // Sort Helper
    const sortByValueDesc = (obj) => Object.entries(obj).sort((a, b) => b[1] - a[1]);
    
    const topMethods = sortByValueDesc(methodMap);
    const topCountries = sortByValueDesc(countryMap);
    const topCurrencies = sortByValueDesc(currencyMap);
    const dominantCurrency = topCurrencies[0] ? topCurrencies[0][0] : 'USD';

    // Find The Whale (Top Customer)
    const whaleEntry = Object.entries(customerSpendMap).sort((a, b) => b[1].total - a[1].total)[0];
    
    // Find Peak Hour
    const peakHourIndex = hourlyMap.indexOf(Math.max(...hourlyMap));
    const formatHour = (h) => `${h % 12 || 12}${h < 12 ? 'AM' : 'PM'}`;

    return {
      payments: {
        velocity: {
          total_transactions: total,
          successful_payments: successCount,
          success_rate_percentage: total === 0 ? 0 : Math.round((successCount / total) * 100),
          total_volume_processed_raw: totalVolume,
          dominant_currency: dominantCurrency,
          insight_text: `You processed ${successCount} successful payments, mostly in ${dominantCurrency}.`
        },

        financial_health: {
          average_order_value: successCount === 0 ? 0 : Math.round(totalVolume / successCount),
          refund_rate_percentage: successCount === 0 ? 0 : Number((refundCount / successCount).toFixed(2)),
          dispute_free_rate_percentage: total === 0 ? 100 : Number(((total - disputeCount) / total * 100).toFixed(2)),
          insight_text: disputeCount === 0 
            ? "Flawless victory. You had zero disputes this period." 
            : `You maintained a strong dispute-free rate of ${((total - disputeCount) / total * 100).toFixed(1)}%.`
        },

        payment_pop_culture: {
          favorite_method: topMethods[0] ? topMethods[0][0] : 'N/A',
          method_diversity: Object.keys(methodMap).length,
          digital_product_share: total === 0 ? 0 : Math.round((digitalProductCount / total) * 100),
          insight_text: topMethods[0] 
            ? `Your customers love paying with ${topMethods[0][0]}.` 
            : 'Diverse payment methods utilized.'
        },

        temporal_insights: {
          golden_hour: formatHour(peakHourIndex),
          golden_hour_volume: hourlyMap[peakHourIndex],
          insight_text: `Your store lights up around ${formatHour(peakHourIndex)}. That's your prime time.`
        },

        global_reach: {
          top_country: topCountries[0] ? topCountries[0][0] : null,
          total_countries_served: Object.keys(countryMap).length,
          international_share: topCountries[0] 
            ? Math.round(((total - topCountries[0][1]) / total) * 100) // % of payments NOT from top country
            : 0
        },

        hall_of_fame: whaleEntry ? {
          top_shopper_id: whaleEntry[0],
          top_shopper_volume: whaleEntry[1].total,
          shopper_loyalty_count: whaleEntry[1].count,
          insight_text: `A special shoutout to ${whaleEntry[1].name}, your MVP customer of the year.`
        } : null
      }
    };
  }
}
