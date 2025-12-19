import axios from 'axios';
import fs from 'fs';
import { withRetry } from './utils.js';

export class Products {
  _apiKey;
  _baseUrl = 'https://live.dodopayments.com';

  constructor(apiKey) {
    if (!apiKey) throw new Error('API Key is mandatory to initialize DodoPayments');
    this._apiKey = apiKey;
  }

  async getWrapped(options = {}) {
    // Default to a larger page size to capture as much of the catalog as possible
    const { maxTries = 3, page_size = 100, mocked = false } = options;

    if(mocked) return JSON.parse(fs.readFileSync('./sample_outputs/products.json'));

    const fetchProducts = () =>
      axios.get(`${this._baseUrl}/products`, {
        params: { page_size },
        headers: { Authorization: `Bearer ${this._apiKey}` }
      });

    try {
      const response = await withRetry(fetchProducts, maxTries);
      const products = response.data.items || [];
      return this._processInsights(products);
    } catch (error) {
      console.error('Failed to generate Product Wrapped:', error.message);
      throw error;
    }
  }

  _processInsights(products) {
    const total = products.length;
    
    // Counters & Accumulators
    let recurringCount = 0;
    let oneTimeCount = 0;
    let payWhatYouWantCount = 0;
    let taxInclusiveCount = 0;
    let totalValueAccumulator = 0; // Raw accumulation of price values
    let productsWithDiscounts = 0;
    
    // Maps
    const taxCategoryMap = {};
    const currencyMap = {};
    const creationMonthMap = {};
    
    // High/Low tracking
    let mostExpensiveProduct = null;
    let cheapestProduct = null; // Excluding 0/free if possible, unless all are free

    for (const product of products) {
      const {
        name,
        created_at,
        is_recurring,
        tax_category,
        tax_inclusive,
        currency,
        price,
        price_detail
      } = product;

      // 1. Business Model DNA
      if (is_recurring) recurringCount++;
      else oneTimeCount++;

      // 2. Pricing & Generosity
      // Resolve effective price from root or price_detail
      let effectivePrice = price; 
      let effectiveCurrency = currency;
      let hasDiscount = false;
      let isPwyw = false;

      // Dig deeper into price_detail if available for specifics
      if (price_detail) {
        // Check for specific flags inside the OneOf structure
        // Note: In a real scenario, we check the 'type' to know which schema to look at
        if (price_detail.pay_what_you_want) isPwyw = true;
        if (price_detail.discount && price_detail.discount > 0) hasDiscount = true;
        
        // If root price is null, try to grab from detail (fallback logic)
        if (effectivePrice === null || effectivePrice === undefined) {
           effectivePrice = price_detail.price || price_detail.fixed_price || 0;
        }
      }

      if (isPwyw) payWhatYouWantCount++;
      if (hasDiscount) productsWithDiscounts++;
      
      // Accumulate Value (Naive sum, ignoring currency differences for "volume" magnitude)
      if (effectivePrice) totalValueAccumulator += effectivePrice;

      // Track High Ticket Item
      if (effectivePrice > 0) {
        if (!mostExpensiveProduct || effectivePrice > mostExpensiveProduct.price) {
          mostExpensiveProduct = { name, price: effectivePrice, currency: effectiveCurrency };
        }
        if (!cheapestProduct || effectivePrice < cheapestProduct.price) {
          cheapestProduct = { name, price: effectivePrice, currency: effectiveCurrency };
        }
      }

      // 3. Tax & Compliance
      if (tax_category) {
        taxCategoryMap[tax_category] = (taxCategoryMap[tax_category] || 0) + 1;
      }
      if (tax_inclusive) taxInclusiveCount++;

      // 4. Currency Spread
      if (effectiveCurrency) {
        currencyMap[effectiveCurrency] = (currencyMap[effectiveCurrency] || 0) + 1;
      }

      // 5. Productivity (Creation Date)
      const month = new Date(created_at).toLocaleString('default', { month: 'long' });
      creationMonthMap[month] = (creationMonthMap[month] || 0) + 1;
    }

    // --- Sorters & Aggregators ---

    const topTaxCategory = Object.entries(taxCategoryMap).sort((a, b) => b[1] - a[1])[0];
    const topCurrency = Object.entries(currencyMap).sort((a, b) => b[1] - a[1])[0];
    const mostProductiveMonth = Object.entries(creationMonthMap).sort((a, b) => b[1] - a[1])[0];

    // Determine "Business Personality"
    let personality = 'The Hybrid Shop';
    if (recurringCount > oneTimeCount * 2) personality = 'The SaaS Architect';
    if (oneTimeCount > recurringCount * 2) personality = 'The Digital Merchant';

    return {
      products: {
        summary: {
          total_products: total,
          business_personality: personality,
          most_productive_month: mostProductiveMonth?.[0] || 'N/A',
          insight_text: `You built a ${total}-product empire, mostly in ${mostProductiveMonth?.[0]}.`
        },

        business_model_dna: {
          recurring_products: recurringCount,
          one_time_products: oneTimeCount,
          is_subscription_heavy: recurringCount > oneTimeCount,
          insight_text: recurringCount > oneTimeCount 
            ? 'You bet big on recurring revenue this year.' 
            : 'Transactional sales were your bread and butter.'
        },

        pricing_strategy: {
          highest_ticket_item: mostExpensiveProduct,
          lowest_ticket_item: cheapestProduct,
          pay_what_you_want_count: payWhatYouWantCount,
          discounted_products_count: productsWithDiscounts,
          primary_currency: topCurrency?.[0] || 'USD',
          insight_text: mostExpensiveProduct 
            ? `Your '${mostExpensiveProduct.name}' defined your premium tier.`
            : 'A balanced pricing strategy across the board.'
        },

        compliance_profile: {
          dominant_tax_category: topTaxCategory?.[0] || 'N/A',
          category_distribution: taxCategoryMap,
          tax_inclusive_products: taxInclusiveCount,
          insight_text: topTaxCategory 
            ? `You focused heavily on ${topTaxCategory[0].replace(/_/g, ' ')}.` 
            : 'Diverse product categories found here.'
        }
      }
    };
  }
}
