import axios from 'axios';
import fs from 'fs';
import { withRetry } from './utils.js';

export class Refunds {
  _apiKey;
  _baseUrl = 'https://live.dodopayments.com';

  constructor(apiKey) {
    if (!apiKey) throw new Error('API Key is mandatory to initialize DodoPayments');
    this._apiKey = apiKey;
  }

  async getWrapped(options = {}) {
    const { maxTries = 3, page_size = 100, mocked = false } = options;

    if(mocked) return JSON.parse(fs.readFileSync('./sample_outputs/refunds.json'));

    // In a real scenario, you might want to handle pagination loop here to get ALL refunds
    const fetchRefunds = () =>
      axios.get(`${this._baseUrl}/refunds`, {
        params: { page_size },
        headers: { Authorization: `Bearer ${this._apiKey}` }
      });

    try {
      const response = await withRetry(fetchRefunds, maxTries);
      const refunds = response.data.items || [];
      return this._processInsights(refunds);
    } catch (error) {
      console.error('Failed to generate Refund Wrapped:', error.message);
      throw error;
    }
  }

  _processInsights(refunds) {
    const statusCount = {};
    const reasonMap = {};
    const currencyVolumeMap = {};
    const monthMap = {};
    const dayMap = {};

    let successfulRefunds = 0;
    let failedRefunds = 0; // "Revenue Saved"
    let pendingRefunds = 0;
    
    let partialCount = 0;
    let fullCount = 0;

    let totalProcessedCount = 0;

    // For checking "Time of year" trends
    const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

    for (const ref of refunds) {
      const {
        status,
        amount,
        currency,
        reason,
        is_partial,
        created_at
      } = ref;

      totalProcessedCount++;

      // 1. Status Breakdown
      statusCount[status] = (statusCount[status] || 0) + 1;

      if (status === 'succeeded') {
        successfulRefunds++;
        
        // 2. Financial Impact (Volume by Currency)
        if (currency && amount) {
            currencyVolumeMap[currency] = (currencyVolumeMap[currency] || 0) + amount;
        }

        // 3. Partial vs Full (Only relevant for successful/processed ones usually)
        if (is_partial) {
            partialCount++;
        } else {
            fullCount++;
        }
      } else if (status === 'failed') {
        failedRefunds++;
      } else if (status === 'pending' || status === 'review') {
        pendingRefunds++;
      }

      // 4. "The Why" - Reason Analysis
      // Normalize reason to handle nulls or messy strings
      const normalizedReason = reason ? reason.toLowerCase().trim() : 'no_reason_provided';
      reasonMap[normalizedReason] = (reasonMap[normalizedReason] || 0) + 1;

      // 5. "The When" - Temporal Analysis
      const date = new Date(created_at);
      const month = monthNames[date.getMonth()];
      const day = dayNames[date.getDay()];

      monthMap[month] = (monthMap[month] || 0) + 1;
      dayMap[day] = (dayMap[day] || 0) + 1;
    }

    const total = refunds.length;

    // Sort Maps to find "Top" items
    const topReason = Object.entries(reasonMap).sort((a, b) => b[1] - a[1])[0];
    const topCurrency = Object.entries(currencyVolumeMap).sort((a, b) => b[1] - a[1])[0];
    const peakMonth = Object.entries(monthMap).sort((a, b) => b[1] - a[1])[0];
    const peakDay = Object.entries(dayMap).sort((a, b) => b[1] - a[1])[0];

    return {
      refunds: {
        summary: {
          total_refund_attempts: total,
          successful_refunds: successfulRefunds,
          failed_refunds: failedRefunds,
          success_rate: total === 0 ? 0 : Number((successfulRefunds / total).toFixed(2)),
          insight_text: failedRefunds > 0 
            ? `You attempted ${total} refunds, but the system saved you from ${failedRefunds} of them.` 
            : `Clean slate! You processed ${total} refunds with zero failures.`
        },

        financial_impact: {
          total_volume_refunded: topCurrency ? topCurrency[1] : 0,
          primary_currency: topCurrency ? topCurrency[0] : null,
          currencies_affected: Object.keys(currencyVolumeMap).length,
          insight_text: topCurrency 
            ? `Most of your reversals happened in ${topCurrency[0]}.` 
            : 'No financial reversals recorded.'
        },

        negotiation_style: {
          partial_refunds: partialCount,
          full_refunds: fullCount,
          compromise_rate: successfulRefunds === 0 ? 0 : Number((partialCount / successfulRefunds).toFixed(2)),
          insight_text: partialCount > fullCount 
            ? 'You are a master negotiator! You prefer partial settlements over full returns.' 
            : 'You tend to go all-in with full refunds.'
        },

        reason_leaderboard: {
          top_reason: topReason ? topReason[0] : null,
          frequency: topReason ? topReason[1] : 0,
          distribution: reasonMap,
          insight_text: topReason && topReason[0] !== 'no_reason_provided'
            ? `"${topReason[0]}" was the main culprit this year.`
            : 'Mystery remains: Most refunds had no specific reason attached.'
        },

        temporal_trends: {
          peak_refund_month: peakMonth ? peakMonth[0] : null,
          peak_refund_day: peakDay ? peakDay[0] : null,
          insight_text: peakDay 
            ? `Watch out for ${peakDay[0]}s! That's when your customers tend to ask for their money back.` 
            : null
        },

        health_check: {
            status_breakdown: statusCount,
            pending_review_queue: pendingRefunds
        }
      }
    };
  }
}
