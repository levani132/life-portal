import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';

/**
 * LP-48: a sign-up waiting for the code emailed to its address. No account exists yet. The code is
 * stored only as a keyed hash; the row is deleted when the code is used, after five wrong tries,
 * or by Mongo when it expires (`SIGNUP_CODE_MINUTES`). Signing up again replaces it.
 */
@Schema({ collection: 'signup_codes', versionKey: false })
export class SignupCode {
  @Prop({ required: true, unique: true })
  email!: string;

  @Prop({ required: true })
  name!: string;

  @Prop({ required: true })
  passwordHash!: string;

  @Prop({ required: true })
  codeHash!: string;

  @Prop({ required: true, default: 0 })
  attempts!: number;

  /** The terms the person agreed to on the form, recorded on the account when it is made. */
  @Prop()
  agreedVersion?: string;

  /** The person confirmed on the form that they are 16 or older (the minimum age). */
  @Prop()
  adult?: boolean;

  /** LP-287: the Trybe visitor ID sent with the sign-up, kept on the account when it is made. */
  @Prop()
  trybeVid?: string;

  /** LP-331: the creator link's code and when it was clicked, kept on the account when it is made. */
  @Prop()
  trybeCode?: string;

  @Prop()
  trybeClickedAt?: Date;

  /** LP-355: `bio` when that click came through a creator's bio link. */
  @Prop()
  trybeVia?: string;

  @Prop({ required: true })
  createdAt!: Date;

  @Prop({ required: true, expires: 0 })
  expiresAt!: Date;
}
export const SignupCodeSchema = SchemaFactory.createForClass(SignupCode);
