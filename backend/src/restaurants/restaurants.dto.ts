import { IsBoolean, IsIn, IsInt, IsString, IsUUID, Length, Matches, Max, Min } from 'class-validator';
export class ProductDto {
  @IsString() @Length(1, 100) @Matches(/\S/) name!: string;
  @IsString() @Length(0, 300) description!: string;
  @IsString() @Length(1, 40) @Matches(/\S/) category!: string;
  @IsInt() @Min(1) @Max(10000000) price!: number;
  @IsIn(['tacos', 'burger', 'salad', 'coffee', 'pizza', 'dessert', 'drink', 'bowl']) image!: string;
  @IsBoolean() available!: boolean;
  @IsBoolean() featured!: boolean;
}
export class ThemeDto {
  @IsString() @Length(1, 100) @Matches(/\S/) name!: string;
  @IsString() @Length(0, 160) tagline!: string;
  @Matches(/^#[0-9a-fA-F]{6}$/) primaryColor!: string;
  @Matches(/^#[0-9a-fA-F]{6}$/) backgroundColor!: string;
  @IsString() @Length(1, 8) logoText!: string;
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
