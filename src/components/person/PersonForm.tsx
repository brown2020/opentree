'use client';

import { useState, useRef } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { DuplicatePersonWarning } from '@/components/person/DuplicatePersonWarning';
import { PersonFormFields } from '@/components/person/PersonFormFields';
import { personSchema, type PersonSchemaFormData } from '@/lib/utils/validation';
import { findSimilarPersons } from '@/lib/utils/duplicatePerson';
import { formatDateDisplay, formatGedcomDateValue, gedcomDateToJsDate, jsDateToGedcom, parseGedcomDate } from '@/lib/gedcom/date';
import type { Person } from '@/lib/types';
import { timestampToDate } from '@/lib/firebase/firestore';

interface PersonFormProps {
  person?: Person;
  existingPersons?: Person[];
  treeId?: string;
  onSubmit: (data: PersonSchemaFormData) => Promise<void>;
  onCancel: () => void;
  loading?: boolean;
}

/** The stored date as a person would type it. */
function editableDate(date: Person['birthDate'] | undefined, text: string | null | undefined): string {
  const parsed = parseGedcomDate(text);
  // Rarer forms keep their GEDCOM spelling, because the friendly one would not read back the same.
  if (parsed) return parsed.calendar || /^(phrase|interpreted|from|to)/.test(parsed.qualifier) ? formatGedcomDateValue(parsed) : formatDateDisplay(parsed);
  const day = timestampToDate(date ?? null);
  return day ? formatDateDisplay(parseGedcomDate(jsDateToGedcom(day))) : '';
}

export function PersonForm({
  person,
  existingPersons = [],
  treeId,
  onSubmit,
  onCancel,
  loading,
}: PersonFormProps) {
  const [duplicateMatches, setDuplicateMatches] = useState<
    ReturnType<typeof findSimilarPersons> | null
  >(null);
  const pendingDataRef = useRef<PersonSchemaFormData | null>(null);
  const {
    register,
    handleSubmit,
    control,
    watch,
    formState: { errors },
  } = useForm<PersonSchemaFormData>({
    resolver: zodResolver(personSchema),
    defaultValues: {
      firstName: person?.firstName || '',
      lastName: person?.lastName || '',
      middleName: person?.middleName || '',
      maidenName: person?.maidenName || '',
      gender: person?.gender || 'unknown',
      birthDateText: editableDate(person?.birthDate, person?.birthDateText),
      birthPlace: person?.birthPlace || '',
      deathDateText: editableDate(person?.deathDate, person?.deathDateText),
      deathPlace: person?.deathPlace || '',
      isLiving: person?.isLiving ?? true,
      bio: person?.bio || '',
    },
  });

  // eslint-disable-next-line react-hooks/incompatible-library -- watch() is inherently mutable; React Compiler correctly skips this component
  const isLiving = watch('isLiving');

  const handleFormSubmit = async (data: PersonSchemaFormData) => {
    const dated = { ...data, birthDate: gedcomDateToJsDate(parseGedcomDate(data.birthDateText)), deathDate: gedcomDateToJsDate(parseGedcomDate(data.deathDateText)) };
    const payload = data.isLiving
      ? { ...dated, deathDate: null, deathDateText: '', deathPlace: '' }
      : dated;

    if (existingPersons.length > 0 && treeId) {
      const similar = findSimilarPersons(
        payload.firstName,
        payload.lastName,
        payload.birthDate ?? null,
        existingPersons,
        person?.id
      );
      if (similar.length > 0) {
        pendingDataRef.current = payload;
        setDuplicateMatches(similar);
        return;
      }
    }

    await onSubmit(payload);
  };

  const handleContinueDespiteDuplicates = async () => {
    if (!pendingDataRef.current) return;
    await onSubmit(pendingDataRef.current);
    pendingDataRef.current = null;
    setDuplicateMatches(null);
  };

  const handleCancelDuplicateWarning = () => {
    pendingDataRef.current = null;
    setDuplicateMatches(null);
  };

  if (duplicateMatches && duplicateMatches.length > 0 && treeId) {
    return (
      <DuplicatePersonWarning
        matches={duplicateMatches}
        treeId={treeId}
        onContinue={handleContinueDespiteDuplicates}
        onCancel={handleCancelDuplicateWarning}
        loading={loading}
      />
    );
  }

  return (
    <PersonFormFields
      person={person}
      isLiving={isLiving}
      loading={loading}
      errors={errors}
      register={register}
      control={control}
      onCancel={onCancel}
      onSubmit={handleSubmit(handleFormSubmit)}
    />
  );
}
