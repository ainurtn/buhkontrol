import {test} from 'node:test';
import assert from 'node:assert/strict';
import {filterTasks, clientName, hasHubBenefit, ALL, NO_CLIENT} from './registry.ts';

const tasks = [
  {title: 'ФНО 910', due_on: '2027-02-15', period_id: 'p1', client_id: 'ip'},
  {title: 'ФНО 300', due_on: '2026-12-15', period_id: 'p1', client_id: 'too'},
  {title: 'Вручную', due_on: '2026-12-20', period_id: 'p2', client_id: null},
  {title: 'ФНО 200', due_on: '2026-12-15', period_id: 'p1', client_id: 'too'},
];

test('все клиенты — все задачи, по сроку, при равном сроке по названию', () => {
  assert.deepEqual(filterTasks(tasks, ALL, ALL).map((t) => t.title), ['ФНО 200', 'ФНО 300', 'Вручную', 'ФНО 910']);
});

test('выбор клиента оставляет только его задачи', () => {
  assert.deepEqual(filterTasks(tasks, ALL, 'too').map((t) => t.title), ['ФНО 200', 'ФНО 300']);
  assert.deepEqual(filterTasks(tasks, ALL, 'ip').map((t) => t.title), ['ФНО 910']);
});

test('«Без клиента» — задачи, добавленные вручную', () => {
  assert.deepEqual(filterTasks(tasks, ALL, NO_CLIENT).map((t) => t.title), ['Вручную']);
});

test('фильтр клиента сочетается с периодом', () => {
  assert.deepEqual(filterTasks(tasks, 'p2', 'too'), []);
  assert.equal(filterTasks(tasks, 'p1', 'too').length, 2);
});

test('исходный массив не меняется', () => {
  const copy = tasks.map((t) => t.title);
  filterTasks(tasks, ALL, ALL);
  assert.deepEqual(tasks.map((t) => t.title), copy);
});

test('имя клиента: найден / нет клиента / удалён', () => {
  const clients = [{id: 'too', name: 'ТОО «Код Хаб»'}];
  assert.equal(clientName(clients, 'too'), 'ТОО «Код Хаб»');
  assert.equal(clientName(clients, null), '—');
  assert.equal(clientName(clients, 'gone'), '—');
});

test('льгота Astana Hub: только платёж с флагом у клиента-участника (F7)', () => {
  const clients = [{id: 'hub', astana_hub: true}, {id: 'plain', astana_hub: false}];
  assert.equal(hasHubBenefit({kind: 'Платёж', hub_benefit: true, client_id: 'hub'}, clients), true);
  assert.equal(hasHubBenefit({kind: 'Налоги', hub_benefit: true, client_id: 'hub'}, clients), false, 'у форм метки нет');
  assert.equal(hasHubBenefit({kind: 'Платёж', hub_benefit: false, client_id: 'hub'}, clients), false, 'соцплатежи ИП за себя и НДС без льготы');
  assert.equal(hasHubBenefit({kind: 'Платёж', hub_benefit: true, client_id: 'plain'}, clients), false, 'флаг сняли в профиле');
  assert.equal(hasHubBenefit({kind: 'Платёж', hub_benefit: true, client_id: null}, clients), false);
});
