CREATE INDEX `events_source_ts` ON `events` (`source`,`ts`);--> statement-breakpoint
CREATE INDEX `events_level_ts` ON `events` (`level`,`ts`);--> statement-breakpoint
CREATE INDEX `monitors_host` ON `monitors` (`host_id`);--> statement-breakpoint
CREATE INDEX `monitors_public_enabled` ON `monitors` (`is_public`,`enabled`);--> statement-breakpoint
CREATE INDEX `notifications_outcome_ts` ON `notifications` (`outcome`,`ts`);