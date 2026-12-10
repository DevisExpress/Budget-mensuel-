(function(root) {
  'use strict';
  let optionsOpen = false;
  function add(parent, tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    parent.append(node);
    return node;
  }
  function glyph(parent,d) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns,'svg');
    const path = document.createElementNS(ns,'path');
    for (const [k,v] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.65','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',focusable:'false'})) svg.setAttribute(k,v);
    path.setAttribute('d',d);
    svg.append(path);
    parent.prepend(svg);
  }
  function asMetric(source,label) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = source.className;
    for (const {name,value} of source.attributes) if (name.startsWith('data-')) button.setAttribute(name,value);
    const heading = source.querySelector('small');
    if (heading) heading.textContent = label;
    button.append(...source.childNodes);
    source.replaceWith(button);
    return button;
  }
  function mount(view) {
    const page = view?.querySelector(':scope > .exp-page');
    const grid = page?.querySelector('.exp-sum');
    const toolbar = page?.querySelector('.exp-toolbar');
    const addButton = toolbar?.querySelector('[data-add-tx]');
    const searchbox = toolbar?.querySelector('.exp-search');
    const search = searchbox?.querySelector('input');
    if (!grid || !toolbar || !addButton || !search || page.classList.contains('master-expenses')) return;
    const [rawTotal,rawPaid,rawDue,rawProjection] = grid.children;
    if (![rawTotal,rawPaid,rawDue,rawProjection].every(Boolean)) return;

    page.classList.add('master-expenses');
    const section = grid.parentElement;
    section.classList.add('master-expense-hero');
    const heroLabel = 'Total prévu ce mois';
    const total=asMetric(rawTotal,heroLabel);
    const paid=asMetric(rawPaid,'Déjà payé');
    const due=asMetric(rawDue,'Reste à payer');
    const projection=asMetric(rawProjection,'Prévision de fin de mois');
    total.classList.add('master-expense-total');
    section.prepend(total);
    const progress=section.querySelector('.exp-progress');
    const progressLabel=section.querySelector('.exp-progress-lbl');
    if (progress) {
      progress.setAttribute('role','img');
      if (progressLabel?.textContent.trim()) progress.setAttribute('aria-label',progressLabel.textContent.trim());
      section.append(progress);
    }
    const pair=add(section,'div','master-expense-pair');
    pair.append(paid,due);
    progressLabel?.remove();
    grid.remove();

    const actions=add(page,'div','master-expense-actions');
    actions.append(addButton);
    addButton.setAttribute('aria-label','Ajouter une dépense');
    addButton.querySelector('b').textContent='Ajouter une dépense';
    const options=add(actions,'details','master-expense-options');
    const summary=add(options,'summary',null,'Recherche et filtres');
    glyph(summary,'M6 5h12l-5 6v5l-2 3v-8z');
    const selected=page.querySelector('.exp-chips [aria-pressed="true"]:not([data-tx-quick="all"]),.exp-chips .active:not([data-tx-quick="all"])');
    options.open=optionsOpen || Boolean(search.value.trim()) || Boolean(selected);
    options.addEventListener('toggle',()=>{ if (options.isConnected) optionsOpen=options.open; });
    options.append(searchbox);
    search.placeholder='Rechercher par nom, marque ou montant';
    search.setAttribute('aria-label','Rechercher une dépense');
    const searchIcon=searchbox.querySelector('.si');
    if (searchIcon) {
      searchIcon.textContent='';
      glyph(searchIcon,'M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13zm4.5 11 5 5');
    }
    const chips=page.querySelector('.exp-chips');
    if (chips) options.append(chips);
    projection.classList.add('master-expense-projection');
    options.append(projection);
    toolbar.remove();

    for (const tab of page.querySelectorAll('.exp-tab')) {
      tab.setAttribute('aria-pressed',String(tab.classList.contains('active')));
      const label=tab.querySelector('.tt');
      if (label) label.textContent=label.textContent.replace(/^[^\p{L}\p{N}]+/u,'');
    }
    const sort=page.querySelector('.exp-lhead .exp-sort');
    if (sort) {
      sort.textContent='Par date';
      glyph(sort,'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zm2-2v4m10-4v4M3 10h18m-14 4h.1m4.9 0h.1m4.9 0h.1');
    }
  }
  root.ORION_MASTER_EXPENSES=Object.freeze({mount});
  document.getElementById('masterMenu')?.addEventListener('click',()=>document.querySelector('#nav [data-page="plus"]')?.click());
})(window);
