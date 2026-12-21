/**
 * HAMSA-Suite — Domain & Infrastructure Exception Hierarchy
 * Direct TypeScript equivalent of `src/hamsa/core/exceptions.py`.
 */

export class HamsaError extends Error {
  public readonly code: string;

  constructor(message: string, code = 'HAMSA_ERROR') {
    super(message);
    this.name = new.target.name;
    this.code = code;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class ConfigurationError extends HamsaError {
  constructor(message: string) {
    super(message, 'CONFIGURATION_ERROR');
  }
}

export class DatabaseConnectionError extends HamsaError {
  constructor(message: string) {
    super(message, 'DATABASE_CONNECTION_ERROR');
  }
}

export class RepositoryIntegrityError extends HamsaError {
  constructor(message: string) {
    super(message, 'REPOSITORY_INTEGRITY_ERROR');
  }
}

export class ValidationError extends HamsaError {
  constructor(message: string) {
    super(message, 'VALIDATION_ERROR');
  }
}

export class DataNotFoundError extends HamsaError {
  constructor(message: string) {
    super(message, 'DATA_NOT_FOUND_ERROR');
  }
}
