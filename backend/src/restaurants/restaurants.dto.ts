import {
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
} from 'class-validator';
const safeText = /^[^\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]*$/;
export class ProductDto {
  @IsString() @Length(1, 100) @Matches(/\S/) @Matches(safeText) name!: string;
  @IsString() @Length(0, 300) @Matches(safeText) description!: string;
  @IsString() @Length(1, 40) @Matches(/\S/) @Matches(safeText) category!: string;
  @IsOptional() @IsString() @Length(1, 100) @Matches(/\S/) @Matches(safeText) nameEn?: string;
  @IsOptional() @IsString() @Length(0, 300) @Matches(safeText) descriptionEn?: string;
  @IsOptional() @IsString() @Length(1, 40) @Matches(/\S/) @Matches(safeText) categoryEn?: string;
  @IsInt() @Min(1) @Max(10000000) price!: number;
  @IsIn(['tacos', 'burger', 'salad', 'coffee', 'pizza', 'dessert', 'drink', 'bowl']) image!: string;
  @IsBoolean() available!: boolean;
  @IsBoolean() featured!: boolean;
}
export class ThemeDto {
  @IsString() @Length(1, 100) @Matches(/\S/) @Matches(safeText) name!: string;
  @IsString() @Length(0, 160) @Matches(safeText) tagline!: string;
  @Matches(/^#[0-9a-fA-F]{6}$/) primaryColor!: string;
  @Matches(/^#[0-9a-fA-F]{6}$/) backgroundColor!: string;
  @IsString() @Length(1, 8) @Matches(safeText) logoText!: string;
  @IsBoolean() acceptingOrders!: boolean;
}
export class TableDto {
  @IsInt() @Min(1) @Max(999) number!: number;
  @IsInt() @Min(1) @Max(30) seats!: number;
  @IsBoolean() active!: boolean;
}
export class SessionDto {
  @IsUUID() qrToken!: string;
}
