// Persistence layer for users (in-memory stand-in for a real database).

export interface UserRecord {
  id: number;
  email: string;
  active: boolean;
}

export class UserRepository {
  private rows = new Map<number, UserRecord>();
  private seq = 1;

  findById(id: number): UserRecord | undefined {
    return this.rows.get(id);
  }

  save(record: Omit<UserRecord, "id"> & { id?: number }): UserRecord {
    const id = record.id ?? this.seq++;
    const saved: UserRecord = { id, email: record.email, active: record.active };
    this.rows.set(id, saved);
    return saved;
  }
}

export const userRepository = new UserRepository();
