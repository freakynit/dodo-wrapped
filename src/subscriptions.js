import axios from 'axios';
import fs from 'fs';
import { withRetry } from './utils.js';

export class Subscriptions {
  _apiKey;
  _baseUrl = 'https://live.dodopayments.com';

  constructor(apiKey) {
    if (!apiKey) throw new Error('API Key is mandatory to initialize DodoPayments');
    this._apiKey = apiKey;
  }

  async getWrapped(options = {}) {
    const { maxTries = 3, page_size = 100, mocked = false } = options;

    if(mocked) return JSON.parse(fs.readFileSync('./sample_outputs/subscriptions.json'));

    const fetchSubscriptions = () =>
      axios.get(`${this._baseUrl}/subscriptions`, {
        params: { page_size },
        headers: { Authorization: `Bearer ${this._apiKey}` }
      });

    try {
      const response = await withRetry(fetchSubscriptions, maxTries);
      const subscriptions = response.data.items || [];
      return this._processInsights(subscriptions);
    } catch (error) {
      console.error('Failed to generate Subscription Wrapped:', error.message);
      throw error;
    }
  }

  _processInsights(subscriptions) {
    const statusCount = {};
    const productMap = {};
    const countryMap = {};
    const currencyMap = {};
    const intervalMap = {};

    let active = 0;
    let cancelled = 0;
    let trials = 0;
    let onDemand = 0;
    let cancelNextCycle = 0;

    let totalMRR = 0;
    let totalAgeDays = 0;

    const now = Date.now();

    for (const sub of subscriptions) {
      const {
        status,
        created_at,
        trial_period_days,
        on_demand,
        cancel_at_next_billing_date,
        recurring_pre_tax_amount,
        quantity,
        currency,
        subscription_period_interval,
        product_id,
        billing
      } = sub;

      // Status
      statusCount[status] = (statusCount[status] || 0) + 1;
      if (status === 'active') active++;
      if (['cancelled', 'expired', 'failed'].includes(status)) cancelled++;

      // Trials
      if (trial_period_days > 0) trials++;

      // On-demand
      if (on_demand) onDemand++;

      // Cancel intent
      if (cancel_at_next_billing_date) cancelNextCycle++;

      // Age
      const ageDays = Math.floor(
        (now - new Date(created_at).getTime()) / (1000 * 60 * 60 * 24)
      );
      totalAgeDays += ageDays;

      // MRR-ish calculation (normalize to monthly)
      let monthlyAmount = recurring_pre_tax_amount * quantity;
      if (subscription_period_interval === 'Year') {
        monthlyAmount = monthlyAmount / 12;
      }
      totalMRR += monthlyAmount;

      // Product leaderboard
      productMap[product_id] = (productMap[product_id] || 0) + 1;

      // Currency
      currencyMap[currency] = (currencyMap[currency] || 0) + 1;

      // Interval
      intervalMap[subscription_period_interval] =
        (intervalMap[subscription_period_interval] || 0) + 1;

      // Geography
      if (billing?.country) {
        countryMap[billing.country] = (countryMap[billing.country] || 0) + 1;
      }
    }

    const total = subscriptions.length;

    const topProduct = Object.entries(productMap).sort((a, b) => b[1] - a[1])[0];
    const topCountry = Object.entries(countryMap).sort((a, b) => b[1] - a[1])[0];
    const topCurrency = Object.entries(currencyMap).sort((a, b) => b[1] - a[1])[0];
    const topInterval = Object.entries(intervalMap).sort((a, b) => b[1] - a[1])[0];

    return {
      subscriptions: {
        summary: {
          total_subscriptions: total,
          active_subscriptions: active,
          churned_subscriptions: cancelled,
          trial_adoption_rate:
            total === 0 ? 0 : Number((trials / total).toFixed(2)),
          on_demand_rate:
            total === 0 ? 0 : Number((onDemand / total).toFixed(2))
        },

        hero_subscription: topProduct && {
          product_id: topProduct[0],
          active_subscriptions: topProduct[1],
          insight_text: 'Your most loved recurring product this year.'
        },

        lifecycle_insights: {
          average_subscription_age_days:
            total === 0 ? 0 : Math.round(totalAgeDays / total),
          cancelling_next_cycle: cancelNextCycle,
          cancel_intent_rate:
            total === 0
              ? 0
              : Number((cancelNextCycle / total).toFixed(2))
        },

        revenue_signals: {
          estimated_mrr_units: Math.round(totalMRR),
          estimated_arr_units: Math.round(totalMRR * 12),
          insight_text: 'Your subscriptions built predictable revenue momentum.'
        },

        cadence_leaderboard: {
          most_common_billing_interval: topInterval?.[0] || null,
          interval_distribution: intervalMap
        },

        global_footprint: {
          top_country: topCountry?.[0] || null,
          countries_reached: Object.keys(countryMap).length,
          top_currency: topCurrency?.[0] || null,
          currencies_used: Object.keys(currencyMap).length,
          insight_text: 'Your subscriptions crossed borders and currencies.'
        },

        health_check: {
          status_breakdown: statusCount,
          churn_rate:
            total === 0
              ? 0
              : Number((cancelled / total).toFixed(2))
        }
      }
    };
  }
}
