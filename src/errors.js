class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

class ValidationError extends ApiError {
  constructor(message) {
    super(400, 'invalid_request', message);
  }
}

class NotFoundError extends ApiError {
  constructor(message = 'Retro was not found') {
    super(404, 'not_found', message);
  }
}

export { ApiError, NotFoundError, ValidationError };
