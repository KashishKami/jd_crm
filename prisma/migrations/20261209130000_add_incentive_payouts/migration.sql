-- CreateTable
CREATE TABLE `crm_incentive_payouts` (
    `payout_id` INTEGER NOT NULL AUTO_INCREMENT,
    `agent_id` INTEGER NOT NULL,
    `sales_month` CHAR(7) NOT NULL,
    `payout_kind` VARCHAR(20) NOT NULL,
    `gross_inr` DECIMAL(12, 2) NOT NULL,
    `recovered_inr` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `amount_inr` DECIMAL(12, 2) NOT NULL,
    `adjusted_usd` DECIMAL(12, 2) NOT NULL,
    `paid_on` DATE NOT NULL,
    `marked_by_id` INTEGER NOT NULL,
    `marked_by_name` VARCHAR(255) NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    UNIQUE INDEX `crm_incentive_payouts_agent_month_kind_key`(`agent_id`, `sales_month`, `payout_kind`),
    INDEX `crm_incentive_payouts_sales_month_idx`(`sales_month`),
    PRIMARY KEY (`payout_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
