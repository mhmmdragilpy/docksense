CREATE TABLE `containers` (
	`id` text PRIMARY KEY NOT NULL,
	`container_number` text NOT NULL,
	`iso_code` text NOT NULL,
	`size` integer NOT NULL,
	`weight_ton` real NOT NULL,
	`shipping_line` text,
	`destination_port` text,
	`status` text DEFAULT 'PRE_ARRIVAL' NOT NULL,
	`discharged_at` text,
	`gate_out_at` text,
	`predicted_dwell_hours` real,
	`predicted_p25_hours` real,
	`predicted_p75_hours` real,
	`predicted_p90_hours` real,
	`ci_low_hours` real,
	`ci_high_hours` real,
	`predicted_cluster` text,
	`risk_level` text,
	`model_variant` text,
	`recommended_cluster` integer,
	`assigned_block_id` text,
	`bay` integer,
	`row` integer,
	`tier` integer,
	`created_at` text NOT NULL,
	FOREIGN KEY (`assigned_block_id`) REFERENCES `yard_blocks`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `early_warning_alerts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`block_id` text NOT NULL,
	`current_occupancy_ratio` real NOT NULL,
	`severity` text NOT NULL,
	`message` text NOT NULL,
	`dedupe_key` text NOT NULL,
	`is_resolved` integer DEFAULT false NOT NULL,
	`resolved_at` text,
	`triggered_at` text NOT NULL,
	FOREIGN KEY (`block_id`) REFERENCES `yard_blocks`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `early_warning_alerts_dedupe_key_unique` ON `early_warning_alerts` (`dedupe_key`);--> statement-breakpoint
CREATE TABLE `manifest_uploads` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`manifest_key` text NOT NULL,
	`container_count` integer NOT NULL,
	`source` text DEFAULT 'BAPLIE' NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `manifest_uploads_manifest_key_unique` ON `manifest_uploads` (`manifest_key`);--> statement-breakpoint
CREATE TABLE `prediction_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`container_id` text NOT NULL,
	`variant` text NOT NULL,
	`model_version` text NOT NULL,
	`p25_hours` real,
	`median_hours` real NOT NULL,
	`p75_hours` real,
	`p90_hours` real,
	`ci_low_hours` real,
	`ci_high_hours` real,
	`cluster_label` text NOT NULL,
	`recommended_block` text,
	`actual_dwell_hours` real,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_prediction_container` ON `prediction_log` (`container_id`);--> statement-breakpoint
CREATE TABLE `yard_blocks` (
	`id` text PRIMARY KEY NOT NULL,
	`max_bays` integer DEFAULT 10 NOT NULL,
	`max_rows` integer DEFAULT 6 NOT NULL,
	`max_tiers` integer DEFAULT 4 NOT NULL,
	`capacity_teu` integer NOT NULL,
	`warning_threshold_ratio` real DEFAULT 0.75 NOT NULL,
	`created_at` text NOT NULL
);
