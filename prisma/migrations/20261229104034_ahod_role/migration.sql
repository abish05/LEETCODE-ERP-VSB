-- Assistant Head of Department.
--
-- Department-scoped exactly like HOD, and authorised to decide at the HOD stage
-- of the OD approval chain. The chain still has four stages; who may act in the
-- third one widened, and the approval record names whoever actually decided.
--
-- Additive: no existing administrator's role changes, and the new value is
-- unused until someone is assigned it.

-- AlterEnum
ALTER TYPE "AdminRole" ADD VALUE 'AHOD';
