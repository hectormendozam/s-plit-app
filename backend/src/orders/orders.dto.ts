import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
const safeText = /^[^\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]*$/;
export class LineDto {
  @IsUUID() productId!: string;
  @IsInt() @Min(1) @Max(20) quantity!: number;
}
export class CheckoutDto {
  @IsString() @Length(1, 60) @Matches(/\S/) @Matches(safeText) guestName!: string;
  @IsOptional() @IsString() @Length(0, 240) @Matches(safeText) notes = '';
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => LineDto)
  items!: LineDto[];
  @IsInt() @Min(0) @Max(30) tipPercent!: number;
  @IsUUID() requestKey!: string;
}
export class TransitionDto {
  @IsIn(['PREPARING', 'READY', 'COMPLETED']) status!: string;
}
export class DemoPaymentDto {
  @IsBoolean() success!: boolean;
}
export class OrdersQuery {
  @Type(() => Number) @IsInt() @Min(1) @Max(10000) page = 1;
  @Type(() => Number) @IsInt() @Min(1) @Max(200) limit = 50;
  @IsString() @Length(0, 100) search = '';
  @IsIn(['ALL', 'ACTIVE', 'COMPLETED', 'PAYMENT_PENDING', 'CANCELLED']) status = 'ALL';
}
