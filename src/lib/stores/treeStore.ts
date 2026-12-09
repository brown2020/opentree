import { create } from 'zustand';
import type { Tree, Person, Relationship } from '@/lib/types';

interface TreeState {
  currentTree: Tree | null;
  persons: Person[];
  relationships: Relationship[];
  /** `${userId}:${treeId}` the cached persons / relationships were loaded for. */
  personsKey: string | null;
  relationshipsKey: string | null;
  selectedPersonId: string | null;
  rootPersonId: string | null;
  setCurrentTree: (tree: Tree | null) => void;
  setPersons: (persons: Person[], key?: string | null) => void;
  setRelationships: (relationships: Relationship[], key?: string | null) => void;
  setSelectedPersonId: (id: string | null) => void;
  setRootPersonId: (id: string | null) => void;
  addPerson: (person: Person) => void;
  updatePerson: (id: string, updates: Partial<Person>) => void;
  removePerson: (id: string) => void;
}

export const useTreeStore = create<TreeState>((set) => ({
  currentTree: null,
  persons: [],
  relationships: [],
  personsKey: null,
  relationshipsKey: null,
  selectedPersonId: null,
  rootPersonId: null,
  setCurrentTree: (tree) => set({ currentTree: tree }),
  setPersons: (persons, key = null) => set({ persons, personsKey: key }),
  setRelationships: (relationships, key = null) =>
    set({ relationships, relationshipsKey: key }),
  setSelectedPersonId: (id) => set({ selectedPersonId: id }),
  setRootPersonId: (id) => set({ rootPersonId: id }),
  addPerson: (person) =>
    set((state) => ({ persons: [...state.persons, person] })),
  updatePerson: (id, updates) =>
    set((state) => ({
      persons: state.persons.map((p) =>
        p.id === id ? { ...p, ...updates } : p
      ),
    })),
  removePerson: (id) =>
    set((state) => ({
      persons: state.persons.filter((p) => p.id !== id),
      relationships: state.relationships.filter(
        (r) => r.person1Id !== id && r.person2Id !== id
      ),
      selectedPersonId:
        state.selectedPersonId === id ? null : state.selectedPersonId,
      rootPersonId: state.rootPersonId === id ? null : state.rootPersonId,
    })),
}));
