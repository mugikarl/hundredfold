CREATE TABLE `activity_log` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`shop_id` int NOT NULL,
	`actor_type` enum('staff','webhook','system') NOT NULL,
	`actor_id` varchar(255),
	`entity_type` varchar(32) NOT NULL,
	`entity_id` varchar(64),
	`action` varchar(64) NOT NULL,
	`diff` json,
	`created_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	CONSTRAINT `activity_log_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `alerts` (
	`id` int AUTO_INCREMENT NOT NULL,
	`shop_id` int NOT NULL,
	`drop_id` int,
	`variant_id` int,
	`class` enum('vanguard','arcanist','warden','chaplain'),
	`type` enum('SELLOUT_RISK','UNDERPERFORMING','LOW_STOCK','PREORDER_CAP_NEAR','SET_AT_RISK','SET_BROKEN','SET_BONUS_DRIFT') NOT NULL,
	`severity` enum('critical','warning','info') NOT NULL,
	`message` varchar(1000) NOT NULL,
	`status` enum('open','acknowledged','resolved') NOT NULL DEFAULT 'open',
	`dedupe_key` varchar(191) NOT NULL,
	`open_key` varchar(191) GENERATED ALWAYS AS ((CASE WHEN status <> 'resolved' THEN dedupe_key ELSE NULL END)) STORED,
	`created_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	`updated_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	`acknowledged_at` datetime(3),
	`resolved_at` datetime(3),
	`resolved_by` enum('staff','webhook','system'),
	CONSTRAINT `alerts_id` PRIMARY KEY(`id`),
	CONSTRAINT `alerts_shop_open_key_uq` UNIQUE(`shop_id`,`open_key`)
);
--> statement-breakpoint
CREATE TABLE `demand_scores` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`shop_id` int NOT NULL,
	`drop_item_id` int NOT NULL,
	`score` int NOT NULL,
	`tier` enum('hot','watch','steady','cold') NOT NULL,
	`factors` json NOT NULL,
	`velocity_per_hour` double NOT NULL,
	`projected_sellout_at` datetime(3),
	`recommended_restock` int NOT NULL,
	`computed_at` datetime(3) NOT NULL,
	CONSTRAINT `demand_scores_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `drop_items` (
	`id` int AUTO_INCREMENT NOT NULL,
	`shop_id` int NOT NULL,
	`drop_id` int NOT NULL,
	`variant_id` int NOT NULL,
	`stock_cap` int NOT NULL,
	`preorder_enabled` boolean NOT NULL DEFAULT false,
	`preorder_cap` int NOT NULL DEFAULT 0,
	CONSTRAINT `drop_items_id` PRIMARY KEY(`id`),
	CONSTRAINT `drop_items_drop_variant_uq` UNIQUE(`drop_id`,`variant_id`),
	CONSTRAINT `drop_items_caps` CHECK(`drop_items`.`stock_cap` >= 0 AND `drop_items`.`preorder_cap` >= 0)
);
--> statement-breakpoint
CREATE TABLE `drops` (
	`id` int AUTO_INCREMENT NOT NULL,
	`shop_id` int NOT NULL,
	`name` varchar(120) NOT NULL,
	`event_name` varchar(120) NOT NULL,
	`floor` enum('verdant','archive','forge','frost','summit'),
	`status` enum('draft','scheduled','live','ended','cancelled') NOT NULL DEFAULT 'draft',
	`launch_at` datetime(3) NOT NULL,
	`end_at` datetime(3) NOT NULL,
	`notes` text NOT NULL,
	`is_seed` boolean NOT NULL DEFAULT false,
	`created_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	`updated_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	CONSTRAINT `drops_id` PRIMARY KEY(`id`),
	CONSTRAINT `drops_window` CHECK(`drops`.`end_at` > `drops`.`launch_at`)
);
--> statement-breakpoint
CREATE TABLE `inventory_snapshots` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`shop_id` int NOT NULL,
	`variant_id` int NOT NULL,
	`available_qty` int NOT NULL,
	`captured_at` datetime(3) NOT NULL,
	CONSTRAINT `inventory_snapshots_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `processed_webhooks` (
	`webhook_id` varchar(255) NOT NULL,
	`shop_domain` varchar(255) NOT NULL,
	`topic` varchar(64) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	CONSTRAINT `processed_webhooks_webhook_id` PRIMARY KEY(`webhook_id`)
);
--> statement-breakpoint
CREATE TABLE `products` (
	`id` int AUTO_INCREMENT NOT NULL,
	`shop_id` int NOT NULL,
	`shopify_product_id` varchar(64) NOT NULL,
	`title` varchar(255) NOT NULL,
	`handle` varchar(255) NOT NULL,
	`tags_raw` text NOT NULL,
	`class` enum('vanguard','arcanist','warden','chaplain'),
	`slot` enum('head','body','cloak','weapon','trinket','companion'),
	`rarity` enum('common','uncommon','rare','epic','legendary'),
	`floor` enum('verdant','archive','forge','frost','summit'),
	`status` varchar(16) NOT NULL DEFAULT 'ACTIVE',
	`image_url` varchar(1024),
	`updated_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	CONSTRAINT `products_id` PRIMARY KEY(`id`),
	CONSTRAINT `products_shop_gid_uq` UNIQUE(`shop_id`,`shopify_product_id`)
);
--> statement-breakpoint
CREATE TABLE `sales_events` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`shop_id` int NOT NULL,
	`variant_id` int NOT NULL,
	`order_id` varchar(64) NOT NULL,
	`quantity` int NOT NULL,
	`unit_price` decimal(12,2) NOT NULL DEFAULT 0,
	`was_set_purchase` boolean NOT NULL DEFAULT false,
	`is_preorder` boolean NOT NULL DEFAULT false,
	`occurred_at` datetime(3) NOT NULL,
	CONSTRAINT `sales_events_id` PRIMARY KEY(`id`),
	CONSTRAINT `sales_events_order_variant_uq` UNIQUE(`order_id`,`variant_id`)
);
--> statement-breakpoint
CREATE TABLE `scheduler_runs` (
	`id` int AUTO_INCREMENT NOT NULL,
	`shop_id` int NOT NULL,
	`trigger` enum('cron','manual','webhook','seed') NOT NULL,
	`status` enum('running','succeeded','failed') NOT NULL,
	`started_at` datetime(3) NOT NULL,
	`finished_at` datetime(3),
	`stats` json,
	`error` text,
	CONSTRAINT `scheduler_runs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` varchar(255) NOT NULL,
	`shop_domain` varchar(255) NOT NULL,
	`state` varchar(255) NOT NULL DEFAULT '',
	`is_online` boolean NOT NULL DEFAULT false,
	`scope` varchar(1024),
	`expires_at` datetime(3),
	`access_token_enc` text,
	`created_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	`updated_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	CONSTRAINT `sessions_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `set_health_snapshots` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`shop_id` int NOT NULL,
	`class` enum('vanguard','arcanist','warden','chaplain') NOT NULL,
	`status` enum('healthy','at_risk','broken') NOT NULL,
	`slots` json NOT NULL,
	`blocking_slots` json NOT NULL,
	`stocked_slots` int NOT NULL,
	`any_stock_slots` int NOT NULL,
	`set_size` int NOT NULL,
	`computed_at` datetime(3) NOT NULL,
	CONSTRAINT `set_health_snapshots_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `shop_settings` (
	`shop_id` int NOT NULL,
	`weight_sell_through` int NOT NULL,
	`weight_velocity` int NOT NULL,
	`weight_preorder` int NOT NULL,
	`weight_proximity` int NOT NULL,
	`weight_set_pull` int NOT NULL,
	`low_stock_pct` int NOT NULL,
	`underperform_sell_through_pct` int NOT NULL,
	`preorder_near_pct` int NOT NULL,
	`set_low_stock_threshold` int NOT NULL,
	`safety_buffer_pct` int NOT NULL,
	`set_size` int NOT NULL,
	`updated_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	CONSTRAINT `shop_settings_shop_id` PRIMARY KEY(`shop_id`),
	CONSTRAINT `shop_settings_weights_total` CHECK(`shop_settings`.`weight_sell_through` + `shop_settings`.`weight_velocity` + `shop_settings`.`weight_preorder` + `shop_settings`.`weight_proximity` + `shop_settings`.`weight_set_pull` = 100),
	CONSTRAINT `shop_settings_set_size` CHECK(`shop_settings`.`set_size` BETWEEN 2 AND 6)
);
--> statement-breakpoint
CREATE TABLE `shops` (
	`id` int AUTO_INCREMENT NOT NULL,
	`shop_domain` varchar(255) NOT NULL,
	`access_token_enc` text,
	`scopes` varchar(1024) NOT NULL DEFAULT '',
	`installed_at` datetime(3) NOT NULL,
	`uninstalled_at` datetime(3),
	`last_synced_at` datetime(3),
	`recompute_locked_until` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	`updated_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	CONSTRAINT `shops_id` PRIMARY KEY(`id`),
	CONSTRAINT `shops_shop_domain_unique` UNIQUE(`shop_domain`)
);
--> statement-breakpoint
CREATE TABLE `variants` (
	`id` int AUTO_INCREMENT NOT NULL,
	`shop_id` int NOT NULL,
	`product_id` int NOT NULL,
	`shopify_variant_id` varchar(64) NOT NULL,
	`inventory_item_id` varchar(64),
	`title` varchar(255) NOT NULL,
	`sku` varchar(255),
	`price` decimal(12,2) NOT NULL DEFAULT 0,
	`available_qty` int NOT NULL DEFAULT 0,
	`seed_override` boolean NOT NULL DEFAULT false,
	`updated_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	CONSTRAINT `variants_id` PRIMARY KEY(`id`),
	CONSTRAINT `variants_shop_gid_uq` UNIQUE(`shop_id`,`shopify_variant_id`)
);
--> statement-breakpoint
ALTER TABLE `activity_log` ADD CONSTRAINT `activity_log_shop_id_shops_id_fk` FOREIGN KEY (`shop_id`) REFERENCES `shops`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `alerts` ADD CONSTRAINT `alerts_shop_id_shops_id_fk` FOREIGN KEY (`shop_id`) REFERENCES `shops`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `alerts` ADD CONSTRAINT `alerts_drop_id_drops_id_fk` FOREIGN KEY (`drop_id`) REFERENCES `drops`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `alerts` ADD CONSTRAINT `alerts_variant_id_variants_id_fk` FOREIGN KEY (`variant_id`) REFERENCES `variants`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `demand_scores` ADD CONSTRAINT `demand_scores_shop_id_shops_id_fk` FOREIGN KEY (`shop_id`) REFERENCES `shops`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `demand_scores` ADD CONSTRAINT `demand_scores_drop_item_id_drop_items_id_fk` FOREIGN KEY (`drop_item_id`) REFERENCES `drop_items`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `drop_items` ADD CONSTRAINT `drop_items_shop_id_shops_id_fk` FOREIGN KEY (`shop_id`) REFERENCES `shops`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `drop_items` ADD CONSTRAINT `drop_items_drop_id_drops_id_fk` FOREIGN KEY (`drop_id`) REFERENCES `drops`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `drop_items` ADD CONSTRAINT `drop_items_variant_id_variants_id_fk` FOREIGN KEY (`variant_id`) REFERENCES `variants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `drops` ADD CONSTRAINT `drops_shop_id_shops_id_fk` FOREIGN KEY (`shop_id`) REFERENCES `shops`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `inventory_snapshots` ADD CONSTRAINT `inventory_snapshots_shop_id_shops_id_fk` FOREIGN KEY (`shop_id`) REFERENCES `shops`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `inventory_snapshots` ADD CONSTRAINT `inventory_snapshots_variant_id_variants_id_fk` FOREIGN KEY (`variant_id`) REFERENCES `variants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `products` ADD CONSTRAINT `products_shop_id_shops_id_fk` FOREIGN KEY (`shop_id`) REFERENCES `shops`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sales_events` ADD CONSTRAINT `sales_events_shop_id_shops_id_fk` FOREIGN KEY (`shop_id`) REFERENCES `shops`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sales_events` ADD CONSTRAINT `sales_events_variant_id_variants_id_fk` FOREIGN KEY (`variant_id`) REFERENCES `variants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `scheduler_runs` ADD CONSTRAINT `scheduler_runs_shop_id_shops_id_fk` FOREIGN KEY (`shop_id`) REFERENCES `shops`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `set_health_snapshots` ADD CONSTRAINT `set_health_snapshots_shop_id_shops_id_fk` FOREIGN KEY (`shop_id`) REFERENCES `shops`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `shop_settings` ADD CONSTRAINT `shop_settings_shop_id_shops_id_fk` FOREIGN KEY (`shop_id`) REFERENCES `shops`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `variants` ADD CONSTRAINT `variants_shop_id_shops_id_fk` FOREIGN KEY (`shop_id`) REFERENCES `shops`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `variants` ADD CONSTRAINT `variants_product_id_products_id_fk` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `activity_shop_time_idx` ON `activity_log` (`shop_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `activity_shop_entity_idx` ON `activity_log` (`shop_id`,`entity_type`,`entity_id`);--> statement-breakpoint
CREATE INDEX `alerts_shop_status_idx` ON `alerts` (`shop_id`,`status`);--> statement-breakpoint
CREATE INDEX `alerts_drop_idx` ON `alerts` (`drop_id`);--> statement-breakpoint
CREATE INDEX `demand_scores_item_time_idx` ON `demand_scores` (`drop_item_id`,`computed_at`);--> statement-breakpoint
CREATE INDEX `demand_scores_shop_time_idx` ON `demand_scores` (`shop_id`,`computed_at`);--> statement-breakpoint
CREATE INDEX `drop_items_variant_idx` ON `drop_items` (`variant_id`);--> statement-breakpoint
CREATE INDEX `drops_shop_status_launch_idx` ON `drops` (`shop_id`,`status`,`launch_at`);--> statement-breakpoint
CREATE INDEX `drops_shop_launch_idx` ON `drops` (`shop_id`,`launch_at`);--> statement-breakpoint
CREATE INDEX `inventory_snapshots_variant_time_idx` ON `inventory_snapshots` (`variant_id`,`captured_at`);--> statement-breakpoint
CREATE INDEX `processed_webhooks_time_idx` ON `processed_webhooks` (`created_at`);--> statement-breakpoint
CREATE INDEX `products_shop_class_idx` ON `products` (`shop_id`,`class`);--> statement-breakpoint
CREATE INDEX `products_shop_handle_idx` ON `products` (`shop_id`,`handle`);--> statement-breakpoint
CREATE INDEX `sales_events_variant_time_idx` ON `sales_events` (`variant_id`,`occurred_at`);--> statement-breakpoint
CREATE INDEX `sales_events_shop_time_idx` ON `sales_events` (`shop_id`,`occurred_at`);--> statement-breakpoint
CREATE INDEX `scheduler_runs_shop_time_idx` ON `scheduler_runs` (`shop_id`,`started_at`);--> statement-breakpoint
CREATE INDEX `sessions_shop_idx` ON `sessions` (`shop_domain`);--> statement-breakpoint
CREATE INDEX `set_health_shop_class_time_idx` ON `set_health_snapshots` (`shop_id`,`class`,`computed_at`);--> statement-breakpoint
CREATE INDEX `variants_shop_inventory_item_idx` ON `variants` (`shop_id`,`inventory_item_id`);--> statement-breakpoint
CREATE INDEX `variants_product_idx` ON `variants` (`product_id`);