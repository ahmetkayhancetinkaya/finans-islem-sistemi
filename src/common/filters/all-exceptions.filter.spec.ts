import { ArgumentsHost, BadRequestException, HttpStatus, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { BusinessException } from '../exceptions/business.exception';
import { ErrorCode } from '../exceptions/error-codes';
import { AllExceptionsFilter } from './all-exceptions.filter';

describe('AllExceptionsFilter', () => {
  const filter = new AllExceptionsFilter();
  let json: jest.Mock;
  let status: jest.Mock;
  let host: ArgumentsHost;

  beforeEach(() => {
    json = jest.fn();
    status = jest.fn().mockReturnValue({ json });
    host = {
      switchToHttp: () => ({
        getRequest: () => ({ url: '/api/v1/test', method: 'GET' }),
        getResponse: () => ({ status }),
      }),
    } as unknown as ArgumentsHost;
  });

  it('iş kuralı hatasını kendi koduyla döner', () => {
    filter.catch(new BusinessException(ErrorCode.INSUFFICIENT_BALANCE, 'Yetersiz bakiye'), host);

    expect(status).toHaveBeenCalledWith(HttpStatus.UNPROCESSABLE_ENTITY);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 422,
        code: 'INSUFFICIENT_BALANCE',
        message: 'Yetersiz bakiye',
        path: '/api/v1/test',
      }),
    );
  });

  it('validasyon hatalarını alan detaylarıyla döner', () => {
    filter.catch(new BadRequestException(['amount must be positive']), host);

    expect(status).toHaveBeenCalledWith(400);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 'VALIDATION_ERROR',
        details: ['amount must be positive'],
      }),
    );
  });

  it('standart HTTP hatalarını uygun koda eşler', () => {
    filter.catch(new NotFoundException('Bulunamadı'), host);

    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({ statusCode: 404, code: 'NOT_FOUND', message: 'Bulunamadı' }),
    );
  });

  it("yakalanmamış Prisma benzersizlik hatasını 409 CONFLICT'e çevirir", () => {
    filter.catch(
      new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
        code: 'P2002',
        clientVersion: 'test',
        meta: { target: ['account_number'] },
      }),
      host,
    );

    expect(status).toHaveBeenCalledWith(409);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'CONFLICT', details: { fields: ['account_number'] } }),
    );
  });

  it('beklenmeyen hatanın iç detayını sızdırmaz', () => {
    jest.spyOn(filter['logger'], 'error').mockImplementation(() => undefined);

    filter.catch(new Error('db password leaked in stack'), host);

    expect(status).toHaveBeenCalledWith(500);
    const body = json.mock.calls[0][0];
    expect(body.code).toBe('INTERNAL_ERROR');
    expect(body.message).not.toContain('password');
  });
});
