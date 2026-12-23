CREATE TABLE `heartbeat_hours` (
	`monitor_id` integer NOT NULL,
	`hour` integer NOT NULL,
	`status` text NOT NULL,
	`n` integer NOT NULL,
	PRIMARY KEY(`monitor_id`, `hour`, `status`),
	FOREIGN KEY (`monitor_id`) REFERENCES `monitors`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `incidents_started` ON `incidents` (`started_at`);--> statement-breakpoint
-- Hand-written: drizzle-kit does not model triggers. They keep heartbeat_hours exact for every
-- insert, delete (retention prune, monitor cascade) and update of heartbeats.
CREATE TRIGGER `heartbeat_hours_ins` AFTER INSERT ON `heartbeats` BEGIN
  INSERT INTO `heartbeat_hours` (`monitor_id`, `hour`, `status`, `n`) VALUES (NEW.`monitor_id`, NEW.`ts` / 3600000, NEW.`status`, 1)
    ON CONFLICT (`monitor_id`, `hour`, `status`) DO UPDATE SET `n` = `n` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER `heartbeat_hours_del` AFTER DELETE ON `heartbeats` BEGIN
  UPDATE `heartbeat_hours` SET `n` = `n` - 1 WHERE `monitor_id` = OLD.`monitor_id` AND `hour` = OLD.`ts` / 3600000 AND `status` = OLD.`status`;
  DELETE FROM `heartbeat_hours` WHERE `monitor_id` = OLD.`monitor_id` AND `hour` = OLD.`ts` / 3600000 AND `status` = OLD.`status` AND `n` <= 0;
END;
--> statement-breakpoint
CREATE TRIGGER `heartbeat_hours_upd` AFTER UPDATE OF `monitor_id`, `ts`, `status` ON `heartbeats` BEGIN
  UPDATE `heartbeat_hours` SET `n` = `n` - 1 WHERE `monitor_id` = OLD.`monitor_id` AND `hour` = OLD.`ts` / 3600000 AND `status` = OLD.`status`;
  DELETE FROM `heartbeat_hours` WHERE `monitor_id` = OLD.`monitor_id` AND `hour` = OLD.`ts` / 3600000 AND `status` = OLD.`status` AND `n` <= 0;
  INSERT INTO `heartbeat_hours` (`monitor_id`, `hour`, `status`, `n`) VALUES (NEW.`monitor_id`, NEW.`ts` / 3600000, NEW.`status`, 1)
    ON CONFLICT (`monitor_id`, `hour`, `status`) DO UPDATE SET `n` = `n` + 1;
END;
--> statement-breakpoint
-- Existing installs: count what is already there.
INSERT INTO `heartbeat_hours` (`monitor_id`, `hour`, `status`, `n`)
  SELECT `monitor_id`, `ts` / 3600000, `status`, count(*) FROM `heartbeats` GROUP BY 1, 2, 3;
