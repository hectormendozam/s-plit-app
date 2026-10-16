import { Equals, IsEmail, IsIn, IsString, Length, Matches, MaxLength } from 'class-validator';
const safeText = /^[^\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]*$/;
export class LoginDto {
  @IsString() @Length(1, 60) slug!: string;
  @IsEmail() @MaxLength(160) email!: string;
  @IsString() @Length(1, 72) password!: string;
}
export class DemoDto {
  @IsIn(['lumbre', 'oliva']) slug!: string;
  @IsIn(['ADMIN', 'KITCHEN']) role!: string;
}
export class SignupDto {
  @IsString() @Length(1, 100) @Matches(/\S/) @Matches(safeText) name!: string;
  @IsString() @Matches(/^[a-z0-9](?:[a-z0-9-]{1,58}[a-z0-9])$/) slug!: string;
  @IsEmail() @MaxLength(160) email!: string;
  @IsString() @Length(12, 72) password!: string;
  @Equals(true) acceptedTerms!: boolean;
}
