-- Standalone PostgreSQL regression. No persistent writes.
BEGIN;
CREATE TEMP TABLE pe_members (actor text, org text, status text);
CREATE TEMP TABLE pe_roles (actor text, role text, active boolean);
CREATE TEMP TABLE pe_assignments (actor text, client text, org text, status text, starts_at date, ends_at date);
INSERT INTO pe_members VALUES ('a','org','active'),('b','org','active');
INSERT INTO pe_roles VALUES ('a','coach',true),('b','coach',true);
INSERT INTO pe_assignments VALUES ('a','one','org','active',current_date,NULL),('b','two','org','active',current_date,NULL);
CREATE FUNCTION pg_temp.pe_access(p_actor text,p_client text,p_org text) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS (SELECT 1 FROM pg_temp.pe_assignments a
 JOIN pg_temp.pe_members m ON m.actor=a.actor AND m.org=a.org
 JOIN pg_temp.pe_roles r ON r.actor=a.actor AND r.role='coach' AND r.active
 WHERE a.actor=p_actor AND a.client=p_client AND a.org=p_org
 AND m.status='active' AND a.status='active' AND a.starts_at<=current_date
 AND (a.ends_at IS NULL OR a.ends_at>=current_date))
$$;
DO $$ BEGIN
 IF NOT pg_temp.pe_access('a','one','org') OR NOT pg_temp.pe_access('b','two','org')
 OR pg_temp.pe_access('a','two','org') OR pg_temp.pe_access('b','one','org')
 OR pg_temp.pe_access('a','one','other') OR pg_temp.pe_access(NULL,'one','org')
 THEN RAISE EXCEPTION 'isolation failed'; END IF;
 UPDATE pg_temp.pe_assignments SET ends_at=current_date WHERE actor='a';
 IF NOT pg_temp.pe_access('a','one','org') THEN RAISE EXCEPTION 'inclusive boundary failed'; END IF;
 UPDATE pg_temp.pe_assignments SET ends_at=current_date-1 WHERE actor='a';
 IF pg_temp.pe_access('a','one','org') THEN RAISE EXCEPTION 'expiration failed'; END IF;
 UPDATE pg_temp.pe_assignments SET ends_at=NULL,status='ended' WHERE actor='a';
 IF pg_temp.pe_access('a','one','org') THEN RAISE EXCEPTION 'revocation failed'; END IF;
 UPDATE pg_temp.pe_assignments SET status='active' WHERE actor='a';
 UPDATE pg_temp.pe_members SET status='suspended' WHERE actor='a';
 IF pg_temp.pe_access('a','one','org') THEN RAISE EXCEPTION 'membership failed'; END IF;
 UPDATE pg_temp.pe_members SET status='active' WHERE actor='a';
 UPDATE pg_temp.pe_roles SET active=false WHERE actor='a';
 IF pg_temp.pe_access('a','one','org') THEN RAISE EXCEPTION 'role revocation failed'; END IF;
 IF NOT pg_temp.pe_access('b','two','org') THEN RAISE EXCEPTION 'unrelated coach affected'; END IF;
END $$;
ROLLBACK;
