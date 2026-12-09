-- Sales incentives: permission to see every agent's incentives (team view,
-- annual summary, Excel export). Agents always see their own incentives and
-- need no permission for that.
--
-- Granted to Super Admin, Admin and Manager. Safe to re-run: nothing is
-- inserted twice and nothing is updated or deleted.

INSERT INTO `crm_permissions` (`permission_id`, `permission_name`, `permission_description`)
SELECT 66, 'incentives:view-all', 'View every sales agent''s incentives, the annual summary and the Excel export' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `crm_permissions` WHERE `permission_name` = 'incentives:view-all')
  AND NOT EXISTS (SELECT 1 FROM `crm_permissions` WHERE `permission_id` = 66);

-- Fallback if id 66 was already taken by something else.
INSERT INTO `crm_permissions` (`permission_name`, `permission_description`)
SELECT 'incentives:view-all', 'View every sales agent''s incentives, the annual summary and the Excel export' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `crm_permissions` WHERE `permission_name` = 'incentives:view-all');

INSERT IGNORE INTO `crm_role_permissions` (`role_id`, `permission_id`)
SELECT r.`role_id`, p.`permission_id`
FROM `crm_roles` r
JOIN `crm_permissions` p ON p.`permission_name` = 'incentives:view-all'
WHERE r.`role_name` IN ('Super Admin', 'Admin', 'Manager');
