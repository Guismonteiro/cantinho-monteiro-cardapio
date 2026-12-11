-- Proprietário protegido: ninguém pode excluir, desativar, rebaixar ou
-- trocar o email de um membro que já é owner. Criar/promover owner e o
-- bootstrap/seed que garante owner ativo continuam permitidos.
-- Idempotente; o splitter de migrations respeita dollar-quoting da função.

CREATE OR REPLACE FUNCTION protect_store_owner()
RETURNS trigger
LANGUAGE plpgsql
AS $func$
BEGIN
  IF OLD.role = 'owner' THEN
    IF TG_OP = 'DELETE' THEN
      RAISE EXCEPTION 'Proprietário protegido: ninguém pode excluir um proprietário.'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.role <> 'owner' OR NEW.active = false OR lower(NEW.email) <> lower(OLD.email) THEN
      RAISE EXCEPTION 'Proprietário protegido: ninguém pode desativar, rebaixar ou trocar o email de um proprietário.'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$func$;

DROP TRIGGER IF EXISTS store_members_protect_owner ON store_members;

CREATE TRIGGER store_members_protect_owner
BEFORE DELETE OR UPDATE OF role, active, email ON store_members
FOR EACH ROW
EXECUTE FUNCTION protect_store_owner();
