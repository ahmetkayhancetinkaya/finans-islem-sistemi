import { PartialType } from '@nestjs/swagger';
import { CreateCustomerDto } from './create-customer.dto';

/** Tüm alanlar opsiyonel: sadece gönderilen alanlar güncellenir. */
export class UpdateCustomerDto extends PartialType(CreateCustomerDto) {}
