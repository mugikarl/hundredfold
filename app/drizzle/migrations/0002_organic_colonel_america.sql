ALTER TABLE `activity_log` ADD `subject` varchar(255);--> statement-breakpoint
ALTER TABLE `shops` ADD `catalog_updated_at` datetime(3);--> statement-breakpoint
-- Existing entries are named from the current rows, the best record left of them.
-- Orders stay unnamed: their number was never stored.
UPDATE `activity_log` a JOIN `drops` d ON d.`shop_id` = a.`shop_id` AND d.`id` = CAST(a.`entity_id` AS UNSIGNED)
SET a.`subject` = d.`name` WHERE a.`entity_type` = 'drop';--> statement-breakpoint
UPDATE `activity_log` a JOIN `products` p ON p.`shop_id` = a.`shop_id` AND p.`id` = CAST(a.`entity_id` AS UNSIGNED)
SET a.`subject` = LEFT(p.`title`, 255) WHERE a.`entity_type` = 'product';--> statement-breakpoint
UPDATE `activity_log` a
JOIN `variants` v ON v.`shop_id` = a.`shop_id` AND v.`id` = CAST(a.`entity_id` AS UNSIGNED)
JOIN `products` p ON p.`id` = v.`product_id`
SET a.`subject` = LEFT(IF(v.`title` = 'Default Title', p.`title`, CONCAT(p.`title`, ' / ', v.`title`)), 255)
WHERE a.`entity_type` = 'variant';
