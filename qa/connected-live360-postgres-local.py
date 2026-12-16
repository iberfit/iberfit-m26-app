"""Run the exact closed candidate and synthetic SQL tests in a disposable PG cluster.
No URL, connection string, hosted credential or existing cluster is accepted.
Requires PostgreSQL 17 binaries in PATH and a non-root Unix user.
"""
import os
import pathlib
import shutil
import subprocess
import tempfile


def main():
    if os.name != 'posix' or os.geteuid() == 0:
        raise SystemExit('CL360_PG_REQUIRE_NONROOT_UNIX')
    commands = {name: shutil.which(name) for name in ('initdb', 'pg_ctl', 'psql')}
    if not all(commands.values()):
        raise SystemExit('CL360_PG_BINARIES_REQUIRED')
    env = {k: v for k, v in os.environ.items() if not k.startswith('PG')}
    env.update(PGCONNECT_TIMEOUT='5', PGPASSFILE='/dev/null')
    version = subprocess.check_output([commands['psql'], '--version'], env=env, text=True)
    if ' 17.' not in version:
        raise SystemExit('CL360_PG17_REQUIRED')
    sql = pathlib.Path(__file__).resolve().parent / 'sql' / 'connected-live360-postgres-certification.sql'
    with tempfile.TemporaryDirectory(prefix='cl360-pg-') as tmp:
        root = pathlib.Path(tmp)
        data, sock = root / 'data', root / 'sock'
        sock.mkdir(mode=0o700)
        subprocess.run([commands['initdb'], '-D', str(data), '-U', 'cl360_lab', '--auth=trust', '--no-locale', '--encoding=UTF8'], env=env, check=True)
        try:
            subprocess.run([commands['pg_ctl'], '-D', str(data), '-l', str(root/'server.log'), '-o', f"-h '' -k '{sock}' -p 55432", '-w', 'start'], env=env, check=True)
            subprocess.run([commands['psql'], '-X', '-h', str(sock), '-p', '55432', '-U', 'cl360_lab', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-f', str(sql)], env=env, check=True)
            closure = subprocess.check_output([commands['psql'], '-X', '-h', str(sock), '-p', '55432', '-U', 'cl360_lab', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atc', "SELECT NOT enabled AND qa_client_id IS NULL AND NOT has_function_privilege('authenticated','public.iberfit_free_activity_v1(text,jsonb)','EXECUTE') AND NOT has_function_privilege('authenticated','private.cl360_gateway_v1(text,jsonb)','EXECUTE') AND (SELECT count(*)=0 FROM private.cl360_history_v1) AND (SELECT count(*)=0 FROM private.cl360_grant_v1) FROM private.cl360_release_v1"], env=env, text=True).strip()
            if closure != 't':
                raise SystemExit('CL360_POST_TEST_CLOSURE_FAILED')
        finally:
            subprocess.run([commands['pg_ctl'], '-D', str(data), '-m', 'fast', '-w', 'stop'], env=env, check=False)
    print('CL360_DISPOSABLE_POSTGRES_PASS')


if __name__ == '__main__':
    main()
