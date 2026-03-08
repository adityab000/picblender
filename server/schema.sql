-- ================================================================
--  PicBlender — MySQL Workbench Setup Script
--
--  HOW TO USE:
--    1. Open MySQL Workbench
--    2. Connect to your local MySQL server
--    3. File > New Query Tab
--    4. Paste this entire script
--    5. Click the ⚡ Execute All button (or press Ctrl+Shift+Enter)
-- ================================================================

-- STEP 1: Create the database
CREATE DATABASE IF NOT EXISTS picblender
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

-- STEP 2: Use it
USE picblender;

-- STEP 3: Create the users table
CREATE TABLE IF NOT EXISTS users (
  id            INT UNSIGNED    NOT NULL AUTO_INCREMENT,
  email         VARCHAR(255)    NOT NULL,
  password_hash VARCHAR(255)    NOT NULL,   -- bcrypt hash (never plain text)
  created_at    DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP
                                ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY   (id),
  UNIQUE KEY    uq_users_email (email)
) ENGINE  = InnoDB
  DEFAULT CHARSET  = utf8mb4
  COLLATE          = utf8mb4_unicode_ci;

-- STEP 4: Verify
SHOW TABLES;
DESCRIBE users;
SELECT 'picblender database is ready!' AS status;
