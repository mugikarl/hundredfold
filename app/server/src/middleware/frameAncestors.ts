import type { RequestHandler } from 'express';

const SHOP = /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/i;

/**
 * Embedded apps may only be framed by Shopify admin and the shop itself (clickjacking
 * protection Shopify requires of every embedded app).
 */
export const frameAncestors: RequestHandler = (req, res, next) => {
  const shop =
    typeof req.query.shop === 'string' && SHOP.test(req.query.shop) ? req.query.shop : null;
  const ancestors = [
    'https://admin.shopify.com',
    shop ? `https://${shop}` : 'https://*.myshopify.com',
  ];
  res.setHeader('Content-Security-Policy', `frame-ancestors ${ancestors.join(' ')};`);
  next();
};
