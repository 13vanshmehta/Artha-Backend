import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';

export const SocialErrors = {
  usernameTaken: () =>
    new ConflictException({
      errorCode: 'USERNAME_TAKEN',
      message: 'This username is already taken.',
      details: { field: 'username' },
    }),

  usernameCooldown: (nextAllowedAt: Date) =>
    new BadRequestException({
      errorCode: 'USERNAME_CHANGE_COOLDOWN',
      message: `You can change your username again after ${nextAllowedAt.toISOString()}.`,
      details: { nextAllowedAt: nextAllowedAt.toISOString() },
    }),

  userNotFound: () =>
    new NotFoundException({
      errorCode: 'USER_NOT_FOUND',
      message: 'User not found.',
    }),

  selfActionNotAllowed: (action: string) =>
    new BadRequestException({
      errorCode: 'SELF_ACTION_NOT_ALLOWED',
      message: `You cannot ${action} yourself.`,
    }),

  userBlocked: () =>
    new ForbiddenException({
      errorCode: 'USER_BLOCKED',
      message: 'This interaction is not permitted due to a block.',
    }),

  connectionPolicyBlocked: () =>
    new ForbiddenException({
      errorCode: 'CONNECTION_REQUEST_POLICY_BLOCKED',
      message:
        'This user’s privacy settings do not allow this connection request.',
    }),

  connectionAlreadyExists: () =>
    new ConflictException({
      errorCode: 'CONNECTION_ALREADY_EXISTS',
      message: 'You are already connected with this user.',
    }),

  connectionPending: () =>
    new ConflictException({
      errorCode: 'CONNECTION_REQUEST_PENDING',
      message: 'A connection request is already pending with this user.',
    }),

  connectionNotFound: () =>
    new NotFoundException({
      errorCode: 'CONNECTION_NOT_FOUND',
      message: 'Connection or request not found.',
    }),

  invalidTransition: (message: string) =>
    new BadRequestException({
      errorCode: 'INVALID_CONNECTION_TRANSITION',
      message,
    }),
};
