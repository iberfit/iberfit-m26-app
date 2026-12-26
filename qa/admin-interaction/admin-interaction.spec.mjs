import {test,expect} from '@playwright/test';

test('person without training filters and service activation preserve the same record',async({page})=>{
  const errors=capturePageErrors(page);
  await page.goto('/qa/admin-interaction/fixture.html?route=clients&lifecycle=1');
  const filter=page.locator('[data-admin-person-filter]');
  const iri=page.locator('[data-admin-client-id="iri-person"]');
  const active=page.locator('[data-admin-client-id="active-person"]');
  await filter.selectOption('no-training');
  await expect(iri).toBeVisible();await expect(active).toBeHidden();
  const service=iri.locator('[data-admin-form="client-training-service"]');
  await expect(service.locator('[name="status"]')).toHaveValue('active');
  await service.locator('[name="reason"]').fill('Comienza entrenamiento');
  await service.locator('button[type="submit"]').click();
  await filter.selectOption('all');
  await expect(page.locator('[data-admin-client-id="iri-person"]')).toHaveAttribute('data-service-kind','training');
  await expect(page.locator('[data-admin-client-id]')).toHaveCount(2);
  const commands=await page.evaluate(()=>globalThis.__IBERFIT_ADMIN_INTERACTION_QA__.commands());
  expect(commands[0].type).toBe('ADMIN_CLIENTE_CAMBIAR_SERVICIO');
  expect(commands[0].payload).toEqual({clientId:'iri-person',status:'active',expectedStatus:'none'});
  expect(errors).toEqual([]);
});

test('IRI entry submits without a weekly training frequency',async({page})=>{
  await page.goto('/qa/admin-interaction/fixture.html?route=clients');
  await page.locator('.m26-crm-create > summary').click();
  const form=page.locator('[data-admin-form="client-create"]');
  await form.locator('[name="name"]').fill('Persona IRI QA');
  await form.locator('[name="email"]').fill('qa-persona@example.invalid');
  // Optional information remains available through a native disclosure.
  await form.locator('[data-client-optional-contact] summary').click();
  await expect(form.locator('[data-client-optional-contact]')).toHaveJSProperty('open',true);
  await form.locator('[name="phone"]').fill('+56 9 5555 0202');
  await form.locator('[name="birthDate"]').fill('1990-04-10');
  await form.locator('[name="sexForNorms"]').selectOption('female');
  await form.locator('[data-client-step="1"] [data-client-wizard-next]').click();
  await expect(form.locator('[name="serviceIntent"]')).toHaveValue('iri');
  await form.locator('[name="modality"]').selectOption('Presencial');
  await expect(form.locator('[name="weeklyFrequency"]')).not.toHaveAttribute('required');
  await expect(form.locator('[name="initialAssessmentMode"]')).toHaveValue('iri');
  await form.locator('[data-client-step="2"] [data-client-wizard-next]').click();
  await form.locator('[name="objective"]').fill('Conocer mi punto de partida');
  await form.locator('[data-client-step="3"] [data-client-wizard-next]').click();
  await form.locator('[data-client-step="4"] [data-client-wizard-next]').click();
  await form.locator('[data-client-create-submit]').click();
  const commands=await page.evaluate(()=>globalThis.__IBERFIT_ADMIN_INTERACTION_QA__.commands());
  expect(commands).toHaveLength(1);
  expect(commands[0].payload.initialLifecycleStatus).toBe('onboarding');
  expect(commands[0].payload.entryIntent).toBe('iri');
  expect(commands[0].payload.trainingServiceStatus).toBe('none');
  expect(commands[0].payload.frequency).toBe('');
});

test('field presets and results retain exact protocols without invented norms',async({page})=>{
  const errors=capturePageErrors(page);
  await page.goto('/qa/admin-interaction/iri-field.fixture.html');
  const form=page.locator('[data-workflow-form="iri"]');
  await expect(form.locator('[name="weeklyFrequency"]')).toHaveValue('');
  await expect(form.locator('[name="weeklyFrequency"]')).not.toHaveAttribute('required');
  const setup=form.locator('[data-iri-setup]');
  const toggle=setup.locator('[data-iri-setup-toggle]');
  const panel=setup.locator('[data-iri-setup-content]');
  await expect(toggle).toHaveAttribute('aria-expanded','false');
  await expect(panel).toBeHidden();
  await expect.poll(()=>page.evaluate(()=>{
    const button=document.querySelector('[data-iri-setup-toggle]');
    return Boolean(button&&button.isConnected&&button.closest('[data-workflow-form="iri"]'));
  })).toBe(true);
  await expect(toggle).toHaveAttribute('data-iri-setup-ready','');
  await expect(toggle).toBeEnabled();
  // Record the trusted mobile Chromium event route and state transitions only
  // for this synthetic fixture. A click can be swallowed between down and up.
  await page.evaluate(()=>{
    const button=document.querySelector('[data-iri-setup-toggle]');
    const journal=[];
    globalThis.__IBERFIT_IRI_TOUCH_JOURNAL__=journal;
    for(const name of ['pointerdown','pointerup','mousedown','mouseup','click','touchstart','touchend']){
      document.addEventListener(name,(event)=>{
        if(journal.length>25)return;
        journal.push({event:name,target:event.target?.tagName,
          targetClass:String(event.target?.className||'').slice(0,140),
          targetId:event.target?.id||'',
          inButton:event.composedPath?.().includes(button)||false,
          trusted:event.isTrusted,detail:event.detail||0,
          pointerType:event.pointerType||''});
      },{capture:true});
    }
    new MutationObserver(()=>{
      journal.push({change:'aria',expanded:button.getAttribute('aria-expanded'),
        hidden:document.querySelector('[data-iri-setup-content]')?.hidden});
    }).observe(button,{attributes:true,attributeFilter:['aria-expanded']});
  });
  await toggle.scrollIntoViewIfNeeded();
  await toggle.click();
  const mobileTouchEvidence=await page.evaluate(()=>{
    const button=document.querySelector('[data-iri-setup-toggle]');
    const rect=button.getBoundingClientRect();
    const hit=document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2);
    const stack=document.elementsFromPoint(rect.left+rect.width/2,rect.top+rect.height/2)
      .slice(0,8).map(node=>({tag:node.tagName,id:node.id||'',
        cls:String(node.className||'').slice(0,140),
        z:getComputedStyle(node).zIndex,
        position:getComputedStyle(node).position,
        pointer:getComputedStyle(node).pointerEvents}));
    return {expanded:button.getAttribute('aria-expanded'),disabled:button.disabled,
      ready:button.hasAttribute('data-iri-setup-ready'),
      hidden:document.querySelector('[data-iri-setup-content]')?.hidden,
      focus:document.activeElement?.tagName,hit:hit?.tagName,
      hitClass:String(hit?.className||'').slice(0,140),
      buttonBounds:{x:rect.x,y:rect.y,width:rect.width,height:rect.height},
      scrollY:scrollY,stack,
      hitButton:button===hit||button.contains(hit),
      journal:globalThis.__IBERFIT_IRI_TOUCH_JOURNAL__};
  });
  if(mobileTouchEvidence.expanded!=='true')
    console.error('B26_IRI_MOBILE_CLICK_DIAGNOSTIC='+JSON.stringify(mobileTouchEvidence));
  await expect(toggle).toHaveAttribute('aria-expanded','true');
  await expect(panel).toBeVisible();
  for(const preset of ['floor','knees','trx','treadmill'])await form.locator(`[data-iri-setup-preset="${preset}"]`).click();
  // Keyboard can close and reopen without hiding or changing preset values.
  await toggle.focus();
  await toggle.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded','false');
  await expect(panel).toBeHidden();
  await toggle.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded','true');
  await expect(panel).toBeVisible();
  expect(errors,'the field fixture and controller must initialize without runtime errors').toEqual([]);
  await expect(form.locator('[data-iri-preset-status]')).toContainText('Preparación aplicada');
  // Populate hidden wizard steps through DOM to inspect the real controller's
  // normalization without manufacturing completed-step or approval state.
  await form.evaluate((node)=>{
    const values={pushUps:'12',pushDurationSeconds:'60',pushValid:'on',trxRowRepetitions:'14',trxHeelDistanceCm:'110',trxValid:'on',squat60Repetitions:'32',squat60DepthCriterion:'Paralelo visual',squat60Stance:'Base cómoda',squat60Valid:'on',treadmillSpeedKmh:'7',treadmillLocomotionMode:'jog',cardioHrMethod:'chest-strap',cardioRecoveryMode:'standing-passive',stepFinalHr:'150',stepOneMinuteHr:'120',twoMinuteHr:'105',cardioValid:'on'};
    for(const [name,value] of Object.entries(values)){
      const control=node.elements.namedItem(name);
      if(control.type==='checkbox')control.checked=true;else control.value=value;
      control.dispatchEvent(new Event('input',{bubbles:true}));
    }
  });
  const draft=await page.evaluate(()=>globalThis.__IBERFIT_IRI_FIELD_QA__.draft());
  expect(draft.cardio.deltaOneMinute).toBe(30);expect(draft.cardio.deltaTwoMinute).toBe(45);
  for(const id of ['push-test','trx-row','bodyweight-squat-60s','treadmill-three-minute-field']){
    const record=draft.protocolRecords.find((r)=>r.testId===id);
    expect(record.valid,id).toBe(true);expect(record.normEligible,id).toBe(false);
  }
  expect(draft.strength.trxRow.handleHeightCm).toBe(100);
  expect(draft.strength.trxRow.durationSeconds).toBe(60);
  expect(draft.protocolRecords.find((r)=>r.testId==='push-test').protocolMode).toBe('adapted_comparable');
  await expect(form.locator('[data-iri-norm="pushUps"]')).toContainText('Sin nota automática');
  expect(errors).toEqual([]);
});

function capturePageErrors(page){
  const errors=[];
  page.on('pageerror',(error)=>errors.push(String(error?.message||error)));
  page.on('console',(message)=>{
    if(message.type()==='error')errors.push('console:'+message.text());
  });
  return errors;
}

test('Admin Access 360 triages real identity signals without losing cards or creating scroll overflow',async({page})=>{
  const errors=capturePageErrors(page);
  await page.goto('/qa/admin-interaction/fixture.html?route=users&triage=1',{waitUntil:'domcontentloaded'});
  await expect.poll(()=>page.evaluate(()=>globalThis.__IBERFIT_ADMIN_INTERACTION_QA__?.mounted===true)).toBe(true);
  const search=page.locator('[data-admin-user-search]');
  const attention=page.locator('[data-admin-user-filter="attention"]');
  const result=page.locator('[data-admin-user-visible-count]');
  const reset=page.locator('[data-admin-user-filter-reset]');
  const review=page.locator('[data-admin-user-review-filter]');
  await expect(result).toHaveText('4');
  await attention.selectOption('invitation');
  await expect(result).toHaveText('1');
  await expect(page.locator('[data-admin-user-card][data-user-access-state="invitacion_pendiente"]')).toBeVisible();
  await expect(reset).toBeVisible();
  await attention.selectOption('unlinked');
  await expect(result).toHaveText('1');
  await expect(page.locator('[data-admin-user-card][data-user-unlinked="true"]')).toBeVisible();
  await reset.click();
  await expect(result).toHaveText('4');
  await expect(attention).toHaveValue('');
  await expect(reset).toBeHidden();
  await search.fill('inexistente');
  await expect(result).toHaveText('0');
  await review.click();
  await expect(search).toHaveValue('');
  await expect(attention).toHaveValue('integrity');
  await expect(attention).toBeFocused();
  await expect(review).toHaveAttribute('aria-pressed','true');
  await expect(result).toHaveText('1');
  await expect(page.locator('[data-admin-user-card][data-user-integrity="true"]')).toBeVisible();
  const dimensions=await page.evaluate(()=>({
    scrollWidth:document.documentElement.scrollWidth,
    clientWidth:document.documentElement.clientWidth,
  }));
  expect(dimensions.scrollWidth,'Admin filters must not create horizontal page overflow')
    .toBeLessThanOrEqual(dimensions.clientWidth+1);
  expect(errors).toEqual([]);
});

test('Admin user inputs, dropdowns and filters remain interactive through a real controller rerender',async({page,browserName})=>{
  const errors=capturePageErrors(page);
  await page.goto('/qa/admin-interaction/fixture.html?route=users',{waitUntil:'domcontentloaded'});
  await expect.poll(()=>page.evaluate(()=>globalThis.__IBERFIT_ADMIN_INTERACTION_QA__?.mounted===true)).toBe(true);

  const search=page.locator('[data-admin-user-search]');
  await search.click();
  await search.fill('coach.interaccion@iberfit.cl');
  await expect(search).toHaveValue('coach.interaccion@iberfit.cl');
  await expect(search).toBeFocused();
  await expect(page.locator('[data-admin-user-visible-count]')).toHaveText('1');

  const statusFilter=page.locator('[data-admin-user-filter="status"]');
  const roleFilter=page.locator('[data-admin-user-filter="role"]');
  await statusFilter.selectOption('active');
  await roleFilter.selectOption('coach');
  await expect(statusFilter).toHaveValue('active');
  await expect(roleFilter).toHaveValue('coach');
  await expect(page.locator('[data-admin-user-visible-count]')).toHaveText('1');

  const coachCard=page.locator('[data-admin-user-card][data-user-id="22222222-2222-4222-8222-222222222222"]');
  await expect(coachCard).toBeVisible();

  const identity=coachCard.locator('details[data-admin-user-disclosure]');
  await expect(identity,'Ordinary accounts are compact initially').not.toHaveAttribute('open','');
  await identity.locator(':scope > summary').click();
  await expect(identity).toHaveAttribute('open','');
  const details=identity.locator('details.m26-admin-user-management');
  await details.locator('summary').click();
  await expect(details).toHaveAttribute('open','');

  const roleForm=details.locator('[data-admin-form="role-change"]');
  await roleForm.locator('select[name="action"]').selectOption('revoke');
  await roleForm.locator('select[name="role"]').selectOption('coach');
  const roleReason=roleForm.locator('textarea[name="reason"]');
  await roleReason.click();
  await roleReason.fill('Certificación de interacción QA');
  await expect(roleReason).toHaveValue('Certificación de interacción QA');
  await expect(roleReason).toBeFocused();

  const deleteForm=details.locator('[data-admin-form="user-delete"]');
  await deleteForm.locator('input[name="confirmAcknowledged"]').check();
  const confirmValue=deleteForm.locator('input[name="confirmValue"]');
  await confirmValue.fill('coach.interaccion@iberfit.cl');
  await expect(confirmValue).toHaveValue('coach.interaccion@iberfit.cl');
  const confirmPhrase=deleteForm.locator('input[name="confirmPhrase"]');
  await confirmPhrase.fill('ELIMINAR');
  await expect(confirmPhrase).toHaveValue('ELIMINAR');
  const deleteReason=deleteForm.locator('textarea[name="reason"]');
  await deleteReason.fill('Baja QA no enviada');
  await expect(deleteReason).toHaveValue('Baja QA no enviada');

  const statusForm=details.locator('[data-admin-form="user-status"]');
  await statusForm.locator('select[name="status"]').selectOption('suspended');
  await statusForm.locator('textarea[name="reason"]').fill('Cambio QA controlado');
  await statusForm.locator('button[type="submit"]').click();

  await expect(search).toHaveValue('coach.interaccion@iberfit.cl');
  await expect(statusFilter).toHaveValue('active');
  await expect(roleFilter).toHaveValue('coach');
  await expect(page.locator('[data-admin-user-visible-count]')).toHaveText('0');

  await statusFilter.selectOption('suspended');
  await expect(page.locator('[data-admin-user-visible-count]')).toHaveText('1');
  await expect(coachCard).toBeVisible();
  await expect(coachCard.locator('details[data-admin-user-disclosure]'),'Expanded identity survives the acknowledged update').toHaveAttribute('open','');
  await expect(coachCard.locator('details.m26-admin-user-management'),'Expanded protected controls survive refresh').toHaveAttribute('open','');

  if(test.info().project.name.includes('mobile')||test.info().project.name.includes('tablet')){
    await expect(statusFilter).toBeVisible();
    await expect(statusFilter).toBeEnabled();
    const metrics=await statusFilter.evaluate((el)=>{
      const rect=el.getBoundingClientRect();
      return {height:rect.height,fontSize:parseFloat(getComputedStyle(el).fontSize)};
    });
    expect(metrics.height).toBeGreaterThanOrEqual(44);
    expect(metrics.fontSize).toBeGreaterThanOrEqual(16);
  }

  expect(errors,browserName+' emitted browser errors').toEqual([]);
});

test('Admin client-create wizard preserves entered values while selects and steps change',async({page,browserName})=>{
  const errors=capturePageErrors(page);
  await page.goto('/qa/admin-interaction/fixture.html?route=clients',{waitUntil:'domcontentloaded'});
  await expect.poll(()=>page.evaluate(()=>globalThis.__IBERFIT_ADMIN_INTERACTION_QA__?.mounted===true)).toBe(true);

  await page.locator('.m26-crm-create > summary').click();
  const form=page.locator('[data-admin-form="client-create"]');
  await expect(form).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>getComputedStyle(document.scrollingElement).scrollBehavior)).toBe('auto');

  const name=form.locator('input[name="name"]');
  const email=form.locator('input[name="email"]');
  const phone=form.locator('input[name="phone"]');
  await name.fill('Cliente QA Interacción');
  await email.fill('cliente.qa.interaccion@example.com');
  await form.locator('[data-client-optional-contact] summary').click();
  await expect(form.locator('[data-client-optional-contact]')).toHaveJSProperty('open',true);
  await phone.fill('+56 9 5555 0101');
  await form.locator('input[name="birthDate"]').fill('1988-04-16');
  await form.locator('select[name="sexForNorms"]').selectOption('female');
  await form.locator('select[name="preferredContactChannel"]').selectOption('email');

  await expect(name).toHaveValue('Cliente QA Interacción');
  await expect(email).toHaveValue('cliente.qa.interaccion@example.com');
  await expect(phone).toHaveValue('+56 9 5555 0101');
  await expect(form.locator('select[name="sexForNorms"]')).toHaveValue('female');
  await expect(form.locator('select[name="preferredContactChannel"]')).toHaveValue('email');

  // Fail strictly, but identify the field/interaction causing mobile WebKit stalls.
  // Never capture names, email addresses, phone numbers or entered values.
  const invalidStep1=await form.locator('[data-client-step="1"]').evaluate((panel)=>
    [...panel.querySelectorAll('input,select,textarea')]
      .filter((control)=>!control.disabled&&!control.closest('[hidden]')&&!control.checkValidity())
      .map((control)=>({
        name:control.name,
        required:control.required,
        valueMissing:control.validity.valueMissing,
        badInput:control.validity.badInput,
        typeMismatch:control.validity.typeMismatch,
        patternMismatch:control.validity.patternMismatch,
      }))
  );
  expect(invalidStep1,'Step 1 has invalid fields before advancing').toEqual([]);
  // Trace only field names/validation flags and click routing, never entered PII.
  // WebKit occasionally reports a successful click but leaves this valid form at step 1.
  await page.evaluate(()=>{
    const journal=[];
    Object.defineProperty(window,'__IBERFIT_ADMIN_WIZARD_CLICK_TRACE__',{value:journal,configurable:true});
    const capture=(type,phase)=>(event)=>{
      const button=event.target?.closest?.('[data-client-step="1"] [data-client-wizard-next]');
      if(!button)return;
      const form=button.closest('form[data-client-create-wizard]');
      const step=form?.querySelector('[data-client-step="1"]');
      const invalid=[...(step?.querySelectorAll('input,select,textarea')||[])]
        .filter((c)=>!c.disabled&&!c.closest('[hidden]')&&!c.checkValidity())
        .map((c)=>({name:c.name,required:c.required,badInput:c.validity.badInput,valueMissing:c.validity.valueMissing,typeMismatch:c.validity.typeMismatch}));
      journal.push({
        type,phase,currentStep:form?.dataset.clientCurrentStep||'missing',
        ready:form?.dataset.clientWizardReady||'missing',
        invalid,connected:button.isConnected,defaultPrevented:event.defaultPrevented,
        insideRoot:event.composedPath?.().some(x=>x?.id==='qa-root')||false,
      });
      if(journal.length>24)journal.shift();
    };
    for(const type of ['pointerdown','pointerup','mousedown','mouseup','click']){
      document.addEventListener(type,capture(type,'document-capture'),true);
      document.addEventListener(type,capture(type,'document-bubble'));
    }
  });
  await form.locator('[data-client-step="1"] [data-client-wizard-next]').click();
  try{
    await expect(form.locator('[data-client-step="2"]')).toBeVisible();
  }catch(error){
    const diagnostic=await form.evaluate((node)=>({
      currentStep:node.dataset.clientCurrentStep||'unknown',
      nextButtonPresent:!!node.querySelector('[data-client-step="1"] [data-client-wizard-next]'),
      trace:window.__IBERFIT_ADMIN_WIZARD_CLICK_TRACE__||[],
      invalidFields:[...node.querySelectorAll('[data-client-step="1"] input,[data-client-step="1"] select,[data-client-step="1"] textarea')]
        .filter((control)=>!control.disabled&&!control.closest('[hidden]')&&!control.checkValidity())
        .map((control)=>({name:control.name,valueMissing:control.validity.valueMissing,badInput:control.validity.badInput,typeMismatch:control.validity.typeMismatch})),
    }));
    throw new Error('IBERFIT_ADMIN_WIZARD_STEP2_NOT_VISIBLE:'+JSON.stringify(diagnostic),{cause:error});
  }

  const intent=form.locator('select[name="serviceIntent"]');
  const modality=form.locator('select[name="modality"]');
  const frequency=form.locator('input[name="weeklyFrequency"]');
  const duration=form.locator('input[name="sessionDurationMinutes"]');
  const assessment=form.locator('select[name="initialAssessmentMode"]');
  const zone=form.locator('input[name="zone"]');

  await intent.selectOption('training');
  await modality.selectOption('Híbrido');
  await frequency.fill('2');
  await duration.fill('60');
  await assessment.selectOption('iri');
  await form.locator('[data-client-optional-logistics] summary').click();
  await expect(form.locator('[data-client-optional-logistics]')).toHaveJSProperty('open',true);
  await zone.fill('Las Condes');

  await expect(intent).toHaveValue('training');
  await expect(modality).toHaveValue('Híbrido');
  await expect(frequency).toHaveValue('2');
  await expect(duration).toHaveValue('60');
  await expect(assessment).toHaveValue('iri');
  await expect(zone).toHaveValue('Las Condes');

  await form.locator('[data-client-step="2"] [data-client-wizard-prev]').click();
  await expect(form.locator('[data-client-step="1"]')).toBeVisible();
  await expect(name).toHaveValue('Cliente QA Interacción');
  await expect(email).toHaveValue('cliente.qa.interaccion@example.com');
  await expect(phone).toHaveValue('+56 9 5555 0101');

  await form.locator('[data-client-step="1"] [data-client-wizard-next]').click();
  await expect(form.locator('[data-client-step="2"]')).toBeVisible();
  await expect(modality).toHaveValue('Híbrido');
  await expect(frequency).toHaveValue('2');
  await expect(duration).toHaveValue('60');
  await expect(zone).toHaveValue('Las Condes');

  await zone.click();
  await expect(zone).toBeFocused();

  if(test.info().project.name.includes('mobile')||test.info().project.name.includes('tablet')){
    const metrics=await modality.evaluate((el)=>{
      const rect=el.getBoundingClientRect();
      return {height:rect.height,fontSize:parseFloat(getComputedStyle(el).fontSize)};
    });
    expect(metrics.height).toBeGreaterThanOrEqual(44);
    expect(metrics.fontSize).toBeGreaterThanOrEqual(16);
  }

  expect(errors,browserName+' emitted browser errors').toEqual([]);
});


test('Admin mobile Más opens reliably and navigates through the real shell controller',async({page,browserName},testInfo)=>{
  test.skip(!testInfo.project.name.startsWith('admin-mobile-'),'Mobile disclosure regression only.');

  const errors=capturePageErrors(page);
  await page.goto('/qa/admin-interaction/mobile-shell.fixture.html',{waitUntil:'domcontentloaded'});
  await expect.poll(()=>page.evaluate(()=>globalThis.__IBERFIT_ADMIN_MOBILE_SHELL_QA__?.mounted===true)).toBe(true);

  const more=page.locator('details.m26-mobile-more');
  const summary=more.locator(':scope > summary');
  const menu=more.locator('.m26-mobile-more-menu');

  await expect(more).toBeVisible();
  await expect(summary).toHaveAttribute('aria-expanded','false');
  await expect(summary).toHaveAttribute('aria-controls','m26-mobile-more-menu');
  await summary.tap();
  await expect(more).toHaveAttribute('open','');
  await expect(summary).toHaveAttribute('aria-expanded','true');
  await expect(menu).toBeVisible();
  await expect(page.locator('#m26-main')).toHaveAttribute('inert','');
  await expect(page.locator('.m26-topbar')).toHaveAttribute('inert','');
  await expect(page.locator('.m26-shell')).toHaveAttribute('data-m26-mobile-more-open','true');
  await expect(page.locator('.m26-workspace')).toHaveAttribute('data-m26-mobile-more-open','true');
  await expect(page.locator('.m26-mobile-nav')).toHaveCSS('overflow-x','visible');
  await expect(page.locator('.m26-mobile-nav')).toHaveCSS('overflow-y','visible');

  const library=menu.locator('[data-m26-area="biblioteca"]');
  await expect(library).toBeVisible();
  const hitTarget=await library.evaluate((el)=>{
    const rect=el.getBoundingClientRect();
    const x=rect.left+rect.width/2;
    const y=rect.top+rect.height/2;
    const hit=document.elementFromPoint(x,y);
    return {
      matches:hit===el||Boolean(el.contains(hit)),
      hitTag:String(hit?.tagName||''),
      hitClass:String(hit?.className||''),
      hitArea:String(hit?.getAttribute?.('data-m26-area')||''),
    };
  });
  expect(hitTarget.matches,JSON.stringify(hitTarget)).toBe(true);
  await library.tap();

  await expect.poll(()=>page.evaluate(()=>globalThis.__IBERFIT_ADMIN_MOBILE_SHELL_QA__?.activeArea())).toBe('biblioteca');
  await expect(page.locator('[data-qa-current-area="biblioteca"]')).toBeVisible();
  await expect(page.locator('#m26-main')).not.toHaveAttribute('inert','');
  await expect(page.locator('.m26-topbar')).not.toHaveAttribute('inert','');
  await expect(page.locator('.m26-shell')).not.toHaveAttribute('data-m26-mobile-more-open','true');
  await expect(page.locator('.m26-workspace')).not.toHaveAttribute('data-m26-mobile-more-open','true');

  const rerenderedMore=page.locator('details.m26-mobile-more');
  const rerenderedSummary=rerenderedMore.locator(':scope > summary');
  await expect(rerenderedMore).not.toHaveAttribute('open','');
  await rerenderedSummary.tap();
  await expect(rerenderedMore).toHaveAttribute('open','');
  await expect(rerenderedSummary).toHaveAttribute('aria-expanded','true');
  await expect(page.locator('#m26-main')).toHaveAttribute('inert','');

  await page.keyboard.press('Escape');
  await expect(rerenderedMore).not.toHaveAttribute('open','');
  await expect(rerenderedSummary).toHaveAttribute('aria-expanded','false');
  await expect(page.locator('#m26-main')).not.toHaveAttribute('inert','');
  await expect(page.locator('.m26-topbar')).not.toHaveAttribute('inert','');

  await rerenderedSummary.tap();
  await expect(rerenderedMore).toHaveAttribute('open','');
  await expect(page.locator('#m26-main')).toHaveAttribute('inert','');
  await rerenderedSummary.tap({position:{x:3,y:3}});
  await expect(rerenderedMore).not.toHaveAttribute('open','');
  await expect(rerenderedSummary).toHaveAttribute('aria-expanded','false');
  await expect(page.locator('#m26-main')).not.toHaveAttribute('inert','');
  await expect(page.locator('.m26-topbar')).not.toHaveAttribute('inert','');

  expect(errors,browserName+' emitted browser errors').toEqual([]);
});

test('Sidebar settings popover remains above workspace scrollable and receives pointer events',async({page,browserName},testInfo)=>{
  test.skip(testInfo.project.name.includes('mobile'),'Sidebar settings regression applies to desktop and tablet sidebar layouts.');

  const errors=capturePageErrors(page);
  await page.goto('/qa/admin-interaction/fixture.html?route=users',{waitUntil:'domcontentloaded'});
  await expect.poll(()=>page.evaluate(()=>globalThis.__IBERFIT_ADMIN_INTERACTION_QA__?.mounted===true)).toBe(true);

  const settingsMenu=page.locator('.m26-settings-menu').first();
  const summary=settingsMenu.locator(':scope > summary').first();
  await expect(summary).toBeVisible();
  if(testInfo.project.name.includes('tablet'))await summary.tap();else await summary.click();
  await expect(settingsMenu).toHaveAttribute('open','');

  const popover=settingsMenu.locator('.m26-settings-popover').first();
  await expect(popover).toBeVisible();
  await expect(popover).toHaveCSS('overflow-y','auto');

  const target=settingsMenu.locator('[data-m26-area="admin-configuracion"]').first();
  await expect(target).toBeVisible();
  await target.scrollIntoViewIfNeeded();
  const hit=await target.evaluate((el)=>{
    const rect=el.getBoundingClientRect();
    const node=document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2);
    return {
      matches:node===el||Boolean(el.contains(node)),
      hitTag:String(node?.tagName||''),
      hitClass:String(node?.className||''),
      hitArea:String(node?.getAttribute?.('data-m26-area')||''),
      rect:{left:rect.left,top:rect.top,right:rect.right,bottom:rect.bottom,width:rect.width,height:rect.height},
      viewport:{width:innerWidth,height:innerHeight},
      sidebarZ:getComputedStyle(document.querySelector('.m26-sidebar')).zIndex,
      workspaceZ:getComputedStyle(document.querySelector('.m26-workspace')).zIndex,
    };
  });
  expect(hit.rect.left).toBeGreaterThanOrEqual(0);
  expect(hit.rect.right).toBeLessThanOrEqual(hit.viewport.width+1);
  expect(hit.rect.top).toBeGreaterThanOrEqual(0);
  expect(hit.rect.bottom).toBeLessThanOrEqual(hit.viewport.height+1);
  expect(hit.matches,JSON.stringify(hit)).toBe(true);
  if(testInfo.project.name.includes('tablet'))await target.tap();else await target.click();

  expect(errors,browserName+' emitted browser errors').toEqual([]);
});


test('CRM keeps the selected second record after a confirmed service update',async({page})=>{
  await page.goto('/qa/admin-interaction/fixture.html?route=clients&lifecycle=1');
  const entry=page.locator('[data-admin-person-select="active-person"]');
  await entry.click();
  const record=page.locator('[data-admin-client-id="active-person"]');
  const form=record.locator('[data-admin-form="client-training-service"]');
  await form.locator('[name="reason"]').fill('QA continuidad del expediente');
  await form.locator('button[type="submit"]').click();
  await expect(entry).toHaveAttribute('aria-pressed','true');
  await expect(record).toBeVisible();
  await expect(page.locator('.m26-crm-record:visible')).toHaveCount(1);
  await expect.poll(()=>page.evaluate(()=>globalThis.__IBERFIT_ADMIN_INTERACTION_QA__.commands().length)).toBe(1);
});
