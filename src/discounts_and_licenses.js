import axios from 'axios';
import fs from 'fs';
import { withRetry } from './utils.js';

export class DiscountsAndLicenses {
  _apiKey;
  _baseUrl = 'https://live.dodopayments.com';

  constructor(apiKey) {
    if (!apiKey) throw new Error('API Key is mandatory to initialize DodoPayments');
    this._apiKey = apiKey;
  }

  /**
   * Generates year-end "Wrapped" insights for subscriptions
   * (Discounts + License Keys)
   */
  async getWrapped(options = {}) {
    const { maxTries = 3, page_size = 100, mocked = false } = options;

    if(mocked) return JSON.parse(fs.readFileSync('./sample_outputs/discounts_and_licenses.json'));

    const headers = { Authorization: `Bearer ${this._apiKey}` };

    const fetchDiscounts = () =>
      axios.get(`${this._baseUrl}/discounts`, {
        params: { page_size },
        headers
      });

    const fetchLicenses = () =>
      axios.get(`${this._baseUrl}/license_keys`, {
        params: { page_size },
        headers
      });

    try {
      const [discountRes, licenseRes] = await Promise.all([
        withRetry(fetchDiscounts, maxTries),
        withRetry(fetchLicenses, maxTries)
      ]);

      const discounts = discountRes.data.items || [];
      const licenses = licenseRes.data.items || [];

      return this._processInsights(discounts, licenses);
    } catch (error) {
      console.error('Failed to generate Subscriptions Wrapped:', error.message);
      throw error;
    }
  }

  _processInsights(discounts, licenses) {
    /* ------------------ DISCOUNTS ------------------ */

    let totalDiscounts = discounts.length;
    let totalRedemptions = 0;
    let neverExpiring = 0;

    const productRestricted = {};
    let topDiscount = null;
    let highestPercentage = null;

    for (const d of discounts) {
      totalRedemptions += d.times_used || 0;

      if (!d.expires_at) neverExpiring++;

      if (d.restricted_to?.length) {
        for (const pid of d.restricted_to) {
          productRestricted[pid] = (productRestricted[pid] || 0) + 1;
        }
      }

      if (!topDiscount || d.times_used > topDiscount.times_used) {
        topDiscount = d;
      }

      if (
        d.type === 'percentage' &&
        (!highestPercentage || d.amount > highestPercentage.amount)
      ) {
        highestPercentage = d;
      }
    }

    const mostDiscountedProduct = Object.entries(productRestricted).sort(
      (a, b) => b[1] - a[1]
    )[0]?.[0] || null;

    /* ------------------ LICENSE KEYS ------------------ */

    const statusCount = { active: 0, expired: 0, disabled: 0 };
    const customerMap = {};
    let totalActivations = 0;
    let subscriptionLinked = 0;

    let mostActivatedLicense = null;

    for (const l of licenses) {
      statusCount[l.status] = (statusCount[l.status] || 0) + 1;

      totalActivations += l.instances_count || 0;

      if (l.subscription_id) subscriptionLinked++;

      customerMap[l.customer_id] =
        (customerMap[l.customer_id] || 0) + 1;

      if (
        !mostActivatedLicense ||
        l.instances_count > mostActivatedLicense.instances_count
      ) {
        mostActivatedLicense = l;
      }
    }

    const topCustomerId = Object.keys(customerMap).reduce(
      (a, b) => (customerMap[a] > customerMap[b] ? a : b),
      null
    );

    return {
      discountsAndLicenses: {
        summary: {
          discounts_created: totalDiscounts,
          total_discount_redemptions: totalRedemptions,
          license_keys_issued: licenses.length,
          avg_license_activations:
            licenses.length === 0
              ? 0
              : Number((totalActivations / licenses.length).toFixed(2))
        },

        discounts: {
          hero_discount: topDiscount && {
            discount_id: topDiscount.discount_id,
            code: topDiscount.code,
            times_used: topDiscount.times_used,
            insight_text: 'Your most irresistible offer of the year.'
          },

          generosity_award: highestPercentage && {
            discount_id: highestPercentage.discount_id,
            percentage: highestPercentage.amount / 100,
            insight_text: 'This discount showed maximum generosity.'
          },

          product_focus: {
            most_discounted_product: mostDiscountedProduct,
            insight_text: mostDiscountedProduct
              ? 'One product clearly attracted the most incentives.'
              : 'Your discounts were broadly applied across products.'
          },

          lifecycle_health: {
            never_expiring_discounts: neverExpiring,
            insight_text: `${neverExpiring} discounts stayed active without an expiry date.`
          }
        },

        licenses: {
          status_breakdown: statusCount,

          power_license: mostActivatedLicense && {
            license_key_id: mostActivatedLicense.id,
            activations: mostActivatedLicense.instances_count,
            insight_text: 'This license worked the hardest this year.'
          },

          customer_spotlight: topCustomerId && {
            customer_id: topCustomerId,
            licenses_owned: customerMap[topCustomerId],
            insight_text: 'Your most committed licensed customer.'
          },

          subscription_alignment: {
            subscription_linked_licenses: subscriptionLinked,
            insight_text:
              'A strong signal of recurring revenue through licensed subscriptions.'
          }
        }
      }
    };
  }
}
