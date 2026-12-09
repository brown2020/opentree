import { beforeEach, describe, expect, it } from 'vitest';
import { useTreeStore } from './treeStore';
import type { Person, Relationship } from '@/lib/types';

const person = (id: string) => ({ id, firstName: id, lastName: 'Quinn' }) as Person;
const rel = (id: string, type: Relationship['type'], person1Id: string, person2Id: string) =>
  ({ id, type, person1Id, person2Id }) as Relationship;

describe('treeStore.removePerson', () => {
  beforeEach(() => {
    useTreeStore.setState({
      persons: [person('bob'), person('carol'), person('annie'), person('temp')],
      relationships: [
        rel('r1', 'spouse', 'bob', 'carol'),
        rel('r2', 'parent-child', 'bob', 'annie'),
        rel('r3', 'parent-child', 'temp', 'annie'),
        rel('r4', 'spouse', 'carol', 'temp'),
      ],
      personsKey: 'u:T1',
      relationshipsKey: 'u:T1',
      selectedPersonId: 'temp',
      rootPersonId: 'temp',
    });
  });

  it('drops the person and every relationship that names them, on either side', () => {
    useTreeStore.getState().removePerson('temp');
    const state = useTreeStore.getState();
    expect(state.persons.map((p) => p.id)).toEqual(['bob', 'carol', 'annie']);
    expect(state.relationships.map((r) => r.id)).toEqual(['r1', 'r2']);
    expect(state.personsKey).toBe('u:T1');
    expect(state.relationshipsKey).toBe('u:T1');
  });

  it('clears the selection and chart root only when they pointed at the deleted person', () => {
    useTreeStore.getState().removePerson('temp');
    expect(useTreeStore.getState().selectedPersonId).toBeNull();
    expect(useTreeStore.getState().rootPersonId).toBeNull();

    useTreeStore.setState({ selectedPersonId: 'bob', rootPersonId: 'annie' });
    useTreeStore.getState().removePerson('carol');
    expect(useTreeStore.getState().selectedPersonId).toBe('bob');
    expect(useTreeStore.getState().rootPersonId).toBe('annie');
  });
});
