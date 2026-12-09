"""Offline, synthetic, real-browser receipt verification; no network or credentials.
Run with Python Playwright installed and its Chromium browser available.
Optional IBERFIT_CHROMIUM points to a locally installed Chromium executable.
Failure to open a routed origin or access real IndexedDB is a failing gate.
"""
import os
from pathlib import Path
from urllib.parse import urlsplit
from uuid import uuid4
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[2]
ORIGIN = 'https://iberfit-ex64.invalid'
FIXTURE = '/qa/ex64/receipt-fixture.html'

def route_request(route):
    url = urlsplit(route.request.url)
    if f'{url.scheme}://{url.netloc}' != ORIGIN:
        return route.abort()
    path = (ROOT / url.path.lstrip('/')).resolve()
    src = ROOT / 'src' / 'm26'
    allowed = path == ROOT / FIXTURE.lstrip('/') or (
        path.is_relative_to(src) and path.suffix in {'.js', '.css'}
    )
    if not allowed or not path.is_file():
        return route.abort()
    mime = {'.js':'text/javascript', '.css':'text/css', '.html':'text/html'}[path.suffix]
    return route.fulfill(status=200, content_type=mime, body=path.read_bytes())

def load(page, db, suffix=''):
    errors=[]
    def record_error(error):
        errors.append(str(error))
    page.on('pageerror',record_error)
    try:
        page.goto(f'{ORIGIN}{FIXTURE}?db={db}{suffix}', timeout=10000)
        # A DOM id can expose a named Window property before module startup.
        page.wait_for_function("Object.hasOwn(window,'fixture') && typeof window.fixture?.sends === 'number' && typeof window.fixture?.repo?.list === 'function'", timeout=10000)
        assert not errors,errors
    except Exception as error:
        raise AssertionError(f'EX64_LOAD_FAILED:{db}:{suffix}: {errors}') from error
    finally:
        page.remove_listener('pageerror',record_error)

with sync_playwright() as p:
    launch = {'headless':True}
    if os.environ.get('IBERFIT_CHROMIUM'):
        launch['executable_path']=os.environ['IBERFIT_CHROMIUM']
    browser=p.chromium.launch(**launch)
    try:
        for width in (320,390,768,1440):
            context=browser.new_context(viewport={'width':width,'height':950})
            context.route('**/*',route_request)
            page=context.new_page()
            errors=[]
            page.on('pageerror',lambda e:errors.append(str(e)))
            db=f'viewport{width}-{uuid4().hex}'
            load(page,db,'&seed=1')
            assert page.evaluate('fixture.sends')==1, f'{width}px: expected one seed write'
            assert page.evaluate('async()=> (await fixture.primary.get(`m26:operation:${fixture.ownerId}:${fixture.original.operationId}`))?.status')=='ack'
            mode='discordant' if width==320 else 'matching'
            load(page,db,f'&mode={mode}')
            assert page.evaluate('fixture.sends')==0
            assert page.evaluate('fixture.original.status')=='ack'
            manager=page.locator('[data-action-outcome-manager]')
            expect(manager).to_have_count(1)
            manager.evaluate('(n)=>{n.open=true}')
            button=manager.locator('[data-engagement-action="verify-action-receipts"]')
            expect(button).to_be_visible();button.focus();page.keyboard.press('Enter')
            expect(manager.locator('[data-engagement-status="action-manager"]')).to_contain_text('requieren revisión' if width==320 else 'revisión posterior')
            assert page.evaluate('fixture.sends')==0
            expected=1 if width==320 else 0
            assert page.evaluate('async()=> (await fixture.repo.list()).length')==expected
            assert page.evaluate('async()=> Number(!!await fixture.primary.get(`m26:operation:${fixture.ownerId}:${fixture.original.operationId}`))')==expected
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
            assert not errors,errors
            assert not page.evaluate('fixture.errors.length')
            print(f'{width}px PASS: native IndexedDB ACK, reload, readback, keyboard and no replay',flush=True)
            context.close()
        context=browser.new_context();context.route('**/*',route_request)
        a=context.new_page();b=context.new_page()
        db=f'two-tabs-{uuid4().hex}'
        load(a,db,'&seed=1');load(b,db)
        assert a.evaluate('fixture.original.operationId')==b.evaluate('fixture.original.operationId')
        b.evaluate('async()=>fixture.repo.put({...fixture.original,attempts:999})')
        assert a.evaluate('async()=>fixture.repo.removeIfEqual(fixture.original)') is False
        assert b.evaluate('async()=> (await fixture.repo.get(fixture.original.operationId)).attempts')==999
        assert b.evaluate('async()=>fixture.repo.removeIfEqual(await fixture.repo.get(fixture.original.operationId))') is True
        assert a.evaluate('async()=> (await fixture.repo.list()).length')==0
        print('TWO TABS PASS: stale conditional deletion rejected, current record removed',flush=True)
        context.close()
    finally:
        browser.close()
