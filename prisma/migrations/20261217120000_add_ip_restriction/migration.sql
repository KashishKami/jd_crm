-- IP restriction.
--
-- 1. Permission 'access:any-ip': lets a role use the CRM from any IP address,
--    skipping the allowed IP list. Granted to Super Admin only. Super Admin also
--    passes every permission check in code, so it can never be locked out.
-- 2. crm_allowed_ips: the allowed IP list (single addresses or CIDR ranges).
-- 3. crm_ip_settings: the master switch, created OFF. Nothing is restricted
--    until a Super Admin turns it on in Settings > Allowed IPs.
-- 4. crm_ip_block_log: refused sign-ins and requests.
--
-- Safe to re-run: only adds rows and tables, never updates or deletes.

INSERT INTO `crm_permissions` (`permission_id`, `permission_name`, `permission_description`)
SELECT 67, 'access:any-ip', 'Use the CRM from any IP address (skips the allowed IP list)' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `crm_permissions` WHERE `permission_name` = 'access:any-ip')
  AND NOT EXISTS (SELECT 1 FROM `crm_permissions` WHERE `permission_id` = 67);

-- Fallback if id 67 was already taken by something else.
INSERT INTO `crm_permissions` (`permission_name`, `permission_description`)
SELECT 'access:any-ip', 'Use the CRM from any IP address (skips the allowed IP list)' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `crm_permissions` WHERE `permission_name` = 'access:any-ip');

INSERT IGNORE INTO `crm_role_permissions` (`role_id`, `permission_id`)
SELECT r.`role_id`, p.`permission_id`
FROM `crm_roles` r
JOIN `crm_permissions` p ON p.`permission_name` = 'access:any-ip'
WHERE r.`role_name` = 'Super Admin';

CREATE TABLE IF NOT EXISTS `crm_allowed_ips` (
    `allowed_ip_id` INTEGER NOT NULL AUTO_INCREMENT,
    `ip_range` VARCHAR(64) NOT NULL,
    `label` VARCHAR(100) NOT NULL DEFAULT '',
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_by_id` INTEGER NULL,
    `created_by_name` VARCHAR(255) NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    UNIQUE INDEX `crm_allowed_ips_ip_range_key`(`ip_range`),
    PRIMARY KEY (`allowed_ip_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `crm_ip_settings` (
    `id` INTEGER NOT NULL DEFAULT 1,
    `restriction_enabled` BOOLEAN NOT NULL DEFAULT false,
    `updated_by_id` INTEGER NULL,
    `updated_by_name` VARCHAR(255) NULL,
    `updated_at` DATETIME(0) NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

INSERT IGNORE INTO `crm_ip_settings` (`id`, `restriction_enabled`) VALUES (1, false);

CREATE TABLE IF NOT EXISTS `crm_ip_block_log` (
    `block_id` INTEGER NOT NULL AUTO_INCREMENT,
    `user_id` INTEGER NULL,
    `username` VARCHAR(255) NULL,
    `ip` VARCHAR(45) NOT NULL,
    `stage` VARCHAR(10) NOT NULL,
    `path` VARCHAR(255) NOT NULL DEFAULT '',
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    INDEX `crm_ip_block_log_created_at_idx`(`created_at`),
    PRIMARY KEY (`block_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Office IP, so the list is ready before the switch is turned on.
INSERT IGNORE INTO `crm_allowed_ips` (`ip_range`, `label`, `is_active`, `created_by_name`)
VALUES ('103.163.224.78', 'DB Park', true, 'Initial setup');
