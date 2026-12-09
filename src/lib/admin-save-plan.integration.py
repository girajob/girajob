"""Live regression check. Run with a temporary admin auth-session, then
remove its admin role and rerun with --denied. Never use a real account.
"""
import asyncio
import json
import sys
from pathlib import Path
from playwright.async_api import async_playwright
from lovable_playwright_defaults import signed_in_context

ROOT = Path('/tmp/browser/plans-save')
ROOT.mkdir(parents=True, exist_ok=True)

async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        context = await signed_in_context(browser)
        page = await context.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        if '--denied' in sys.argv:
            state = json.loads((ROOT / 'state.json').read_text())
            await page.goto('http://localhost:8080', wait_until='domcontentloaded')
            config = dict(line.split('=', 1) for line in Path('.env').read_text().splitlines() if '=' in line and not line.startswith('#'))
            state['apikey'] = config['VITE_SUPABASE_PUBLISHABLE_KEY'].strip(chr(34)).strip(chr(39))
            result = await page.evaluate('''async ({url, id, apikey}) => {
              const key = Object.keys(localStorage).find(k => k.includes('auth-token'));
              const raw = key ? JSON.parse(localStorage.getItem(key)) : null;
              const session = raw?.access_token ? raw : raw?.currentSession;
              if (!session?.access_token) throw new Error('Missing test session');
              const res = await fetch(url, {method:'POST', headers:{
                'Content-Type':'application/json', 'Authorization':'Bearer '+session.access_token,
                'apikey': apikey
              }, body:JSON.stringify({_id:id,_data:{name:'Unauthorized change',kind:'mensal',price:999,events_per_month:10}})});
              return {status:res.status, body:await res.json()};
            }''', state)
            assert result['status'] == 403, result
            assert result['body']['message'] == 'Sem permissão', result
            print('PASS: authenticated non-admin cannot save a plan')
        else:
            await page.goto('http://localhost:8080/admin/planos', wait_until='domcontentloaded')
            await page.get_by_role('button', name='Novo plano', exact=True).click()
            dialog = page.get_by_role('dialog')
            await dialog.get_by_placeholder('Ex.: Plano 10').fill('Teste salvamento 0071')
            await dialog.get_by_placeholder('0,00').first.fill('199')
            async with page.expect_response(lambda r: '/rpc/admin_save_plan' in r.url) as saved:
                await dialog.get_by_role('button', name='Salvar', exact=True).click()
            response = await saved.value
            assert response.status == 200, await response.text()
            plan_id = await response.json()
            assert isinstance(plan_id, str) and len(plan_id) == 36
            await page.get_by_text('Teste salvamento 0071', exact=True).wait_for()
            await page.screenshot(path=str(ROOT/'created.png'))
            print('PASS: new plan inserted and read back through admin list')
            card = page.locator('div.flex.flex-col').filter(has=page.get_by_text('Teste salvamento 0071', exact=True)).first
            await card.get_by_role('button', name='Editar', exact=True).click()
            await dialog.get_by_placeholder('Ex.: Plano 10').fill('Teste atualizado 0071')
            await dialog.get_by_placeholder('0,00').first.fill('249')
            async with page.expect_response(lambda r: '/rpc/admin_save_plan' in r.url) as updated:
                await dialog.get_by_role('button', name='Salvar', exact=True).click()
            response = await updated.value
            assert response.status == 200, await response.text()
            assert await response.json() == plan_id
            await page.get_by_text('Teste atualizado 0071', exact=True).wait_for()
            async with page.expect_response(lambda r: '/rpc/admin_plans' in r.url) as readback:
                await page.reload()
            rows = await (await readback.value).json()
            row = next(x for x in rows if x['id'] == plan_id)
            assert row['name'] == 'Teste atualizado 0071' and row['price'] == 249
            assert sum(x['id'] == plan_id for x in rows) == 1
            await page.screenshot(path=str(ROOT/'updated.png'))
            (ROOT/'state.json').write_text(json.dumps({'url': response.url, 'id': plan_id}))
            print('PASS: existing plan updated in place, price 249 read back')
            print('test_plan_id:', plan_id)
            assert not errors, errors
        await browser.close()

asyncio.run(main())
