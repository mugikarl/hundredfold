ALTER TABLE `shops` ADD `access_token_expires_at` datetime(3);--> statement-breakpoint
ALTER TABLE `shops` ADD `refresh_token_enc` text;--> statement-breakpoint
ALTER TABLE `shops` ADD `refresh_token_expires_at` datetime(3);