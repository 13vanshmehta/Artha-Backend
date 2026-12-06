-- Optional UPI ID so friends can pay a user from Groups (Pay via UPI).
ALTER TABLE "User" ADD COLUMN "upiId" VARCHAR(100);
