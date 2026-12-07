-- AlterTable
ALTER TABLE `Order` ADD COLUMN `createdById` VARCHAR(191) NULL,
    ADD COLUMN `notes` VARCHAR(500) NULL,
    ADD COLUMN `source` ENUM('manual', 'import', 'seed') NOT NULL DEFAULT 'manual';

-- Backfill: before this migration orders could only come from a CSV import or the demo seed.
UPDATE `Order` SET `source` = 'import' WHERE `importJobId` IS NOT NULL;
UPDATE `Order` SET `source` = 'seed' WHERE `importJobId` IS NULL;

-- CreateIndex
CREATE INDEX `Order_createdById_idx` ON `Order`(`createdById`);

-- AddForeignKey
ALTER TABLE `Order` ADD CONSTRAINT `Order_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
